import "server-only";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ConflictError,
  StoreError,
  type CommitDetail,
  type CommitFile,
  type CommitInput,
  type CommitResult,
  type CommitSummary,
  type ContentStore,
  type DeployStatus,
  type FileEntry,
  type LastChange,
  type LogQuery,
  type StoredFile,
} from "./types";

/**
 * Dépôt git local, piloté par la « plomberie » git (hash-object, write-tree,
 * commit-tree, update-ref) : exactement le modèle de l'API Git Data de GitHub.
 *
 * - Lecture : toujours depuis la branche (jamais depuis la copie de travail).
 * - Écriture : commit atomique de plusieurs fichiers, avec vérification du SHA
 *   attendu de chaque fichier et mise à jour de la branche en « compare-and-swap ».
 * - La copie de travail est resynchronisée pour les fichiers touchés, sans jamais
 *   écraser une modification locale.
 * - Statut de publication : écrit par l'hébergeur simulé (scripts/demo-host.ts)
 *   dans .git/triaina-deploy.json.
 */

type GitResult = { stdout: Buffer; stderr: string; code: number };

const COMMITTER = { name: "Triaina CMS", email: "cms@triaina.fr" };

function git(cwd: string, args: string[], options: { input?: Uint8Array | string; env?: Record<string, string> } = {}) {
  return new Promise<GitResult>((resolve, reject) => {
    const child = spawn("git", args, {
      cwd,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", LC_ALL: "C", ...options.env },
      stdio: ["pipe", "pipe", "pipe"],
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => resolve({ stdout: Buffer.concat(out), stderr: Buffer.concat(err).toString("utf8"), code: code ?? 1 }));
    if (options.input !== undefined) child.stdin.end(options.input);
    else child.stdin.end();
  });
}

async function gitOk(cwd: string, args: string[], options?: Parameters<typeof git>[2]): Promise<string> {
  const result = await git(cwd, args, options);
  if (result.code !== 0) throw new StoreError(`git ${args[0]} a échoué : ${result.stderr.trim()}`);
  return result.stdout.toString("utf8").trim();
}

// Verrou par dépôt : les commits d'un même dépôt passent un par un.
const locks = new Map<string, Promise<unknown>>();
function withLock<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = locks.get(key) ?? Promise.resolve();
  const next = previous.then(task, task);
  locks.set(
    key,
    next.catch(() => undefined),
  );
  return next;
}

const SEP = "\x1f";
const END = "\x1e";

export class LocalStore implements ContentStore {
  constructor(
    private readonly dir: string,
    private readonly branch: string = "main",
  ) {}

  private get ref() {
    return `refs/heads/${this.branch}`;
  }

  private async resolve(ref?: string): Promise<string> {
    const target = ref ?? this.ref;
    const result = await git(this.dir, ["rev-parse", "--verify", "--quiet", `${target}^{commit}`]);
    if (result.code !== 0) throw new StoreError(`Version introuvable : ${target}`, "not_found");
    return result.stdout.toString("utf8").trim();
  }

  async head(): Promise<CommitResult> {
    const out = await gitOk(this.dir, ["log", "-1", `--format=%H${SEP}%cI`, this.ref]);
    const [sha, date] = out.split(SEP);
    return { sha: sha!, date: date! };
  }

  async list(dir: string, ref?: string): Promise<FileEntry[]> {
    const commit = await this.resolve(ref);
    const out = await git(this.dir, ["ls-tree", "-r", "-l", "-z", "--full-tree", commit, "--", dir]);
    if (out.code !== 0) return [];
    return out.stdout
      .toString("utf8")
      .split("\0")
      .filter(Boolean)
      .map((line) => {
        const [meta, path] = line.split("\t") as [string, string];
        const [, type, sha, size] = meta.split(/\s+/);
        return { type, path, sha: sha!, size: Number(size) };
      })
      .filter((entry) => entry.type === "blob")
      .map(({ path, sha, size }) => ({ path, sha, size }));
  }

  async read(path: string, ref?: string): Promise<StoredFile | null> {
    const [file] = await this.readMany([path], ref);
    return file ?? null;
  }

  /** Lecture groupée avec `git cat-file --batch` (un seul processus). */
  async readMany(paths: string[], ref?: string): Promise<Array<StoredFile | null>> {
    if (paths.length === 0) return [];
    const commit = await this.resolve(ref);
    const shas = await git(this.dir, ["cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"], {
      input: paths.map((p) => `${commit}:${p}`).join("\n") + "\n",
    });
    const checks = shas.stdout.toString("utf8").trim().split("\n");
    const found = checks.map((line) => {
      const [sha, type, size] = line.split(" ");
      return type === "blob" ? { sha: sha!, size: Number(size) } : null;
    });
    const wanted = found.filter((f): f is { sha: string; size: number } => f !== null);
    if (wanted.length === 0) return paths.map(() => null);

    const batch = await git(this.dir, ["cat-file", "--batch"], { input: wanted.map((f) => f.sha).join("\n") + "\n" });
    const buffer = batch.stdout;
    const contents = new Map<string, Uint8Array>();
    let offset = 0;
    for (let n = 0; n < wanted.length; n++) {
      const headerEnd = buffer.indexOf(0x0a, offset);
      const [sha, , size] = buffer.subarray(offset, headerEnd).toString("utf8").split(" ");
      const start = headerEnd + 1;
      const end = start + Number(size);
      contents.set(sha!, new Uint8Array(buffer.subarray(start, end)));
      offset = end + 1; // saut du retour à la ligne qui suit chaque objet
    }
    return paths.map((path, i) => {
      const f = found[i];
      if (!f) return null;
      return { path, sha: f.sha, size: f.size, bytes: contents.get(f.sha) ?? new Uint8Array() };
    });
  }

  async commit(input: CommitInput): Promise<CommitResult> {
    return withLock(this.dir, async () => {
      // Deux tentatives : si la branche a bougé pendant l'écriture (autre processus),
      // on recommence sur la nouvelle tête tant que nos fichiers n'ont pas changé.
      for (let attempt = 0; attempt < 3; attempt++) {
        const head = await this.resolve();
        await this.assertExpected(head, input.expected);

        const tmp = await mkdtemp(join(tmpdir(), "triaina-index-"));
        const env = { GIT_INDEX_FILE: join(tmp, "index") };
        try {
          await gitOk(this.dir, ["read-tree", head], { env });
          for (const change of input.changes) {
            if ("delete" in change) {
              await gitOk(this.dir, ["update-index", "--force-remove", "--", change.path], { env });
            } else {
              const blob = await gitOk(this.dir, ["hash-object", "-w", "--stdin"], { input: change.bytes });
              await gitOk(this.dir, ["update-index", "--add", "--cacheinfo", `100644,${blob},${change.path}`], { env });
            }
          }
          const tree = await gitOk(this.dir, ["write-tree"], { env });
          const date = new Date().toISOString();
          const commit = await gitOk(this.dir, ["commit-tree", tree, "-p", head, "-F", "-"], {
            input: input.message,
            env: {
              GIT_AUTHOR_NAME: input.author.name,
              GIT_AUTHOR_EMAIL: input.author.email,
              GIT_AUTHOR_DATE: date,
              GIT_COMMITTER_NAME: COMMITTER.name,
              GIT_COMMITTER_EMAIL: COMMITTER.email,
              GIT_COMMITTER_DATE: date,
            },
          });
          // Mise à jour conditionnelle : échoue si la branche n'est plus sur `head`.
          const update = await git(this.dir, ["update-ref", this.ref, commit, head]);
          if (update.code !== 0) continue;
          await this.syncWorktree(head, commit, input.changes.map((c) => c.path));
          return { sha: commit, date };
        } finally {
          await rm(tmp, { recursive: true, force: true });
        }
      }
      throw new StoreError("Le dépôt est très sollicité, réessayez dans un instant.");
    });
  }

  private async assertExpected(head: string, expected: Record<string, string | null>) {
    const paths = Object.keys(expected);
    if (paths.length === 0) return;
    const current = await this.readMany(paths, head);
    const conflicts = paths.filter((path, i) => (current[i]?.sha ?? null) !== expected[path]);
    if (conflicts.length) throw new ConflictError(conflicts, head);
  }

  /** Met à jour la copie de travail pour les fichiers touchés, sauf s'ils ont des modifications locales. */
  private async syncWorktree(previous: string, commit: string, paths: string[]) {
    const symbolic = await git(this.dir, ["symbolic-ref", "-q", "HEAD"]);
    if (symbolic.stdout.toString("utf8").trim() !== this.ref) return;
    const bare = await gitOk(this.dir, ["rev-parse", "--is-bare-repository"]);
    if (bare === "true") return;
    for (const path of paths) {
      const dirty = await git(this.dir, ["diff", "--quiet", previous, "--", path]);
      if (dirty.code !== 0) continue; // modification locale : on n'y touche pas
      const exists = await git(this.dir, ["cat-file", "-e", `${commit}:${path}`]);
      if (exists.code === 0) await git(this.dir, ["checkout", commit, "--", path]);
      else await git(this.dir, ["rm", "-q", "--cached", "--ignore-unmatch", "--", path]).then(() => rm(join(this.dir, path), { force: true }));
    }
    // L'index suit la nouvelle tête pour que `git status` reste propre.
    await git(this.dir, ["reset", "-q", "--", ...paths]);
  }

  async log(query: LogQuery): Promise<CommitSummary[]> {
    // Chaque commit commence par un marqueur, suivi (si demandé) de la liste des fichiers.
    const args = ["log", `--format=${END}%H${SEP}%an${SEP}%ae${SEP}%aI${SEP}%B${SEP}`, `-n`, String(query.limit)];
    if (query.withFiles) args.push("--name-only");
    if (query.skip) args.push(`--skip=${query.skip}`);
    args.push(this.ref);
    if (query.paths?.length) args.push("--", ...query.paths);
    const out = await gitOk(this.dir, args);
    return out
      .split(END)
      .filter((chunk) => chunk.trim())
      .map((chunk) => {
        const [sha, name, email, date, message, rest] = chunk.split(SEP);
        const files = query.withFiles ? (rest ?? "").split("\n").map((l) => l.trim()).filter(Boolean) : undefined;
        return { sha: sha!.trim(), author: { name: name!, email: email! }, date: date!, message: (message ?? "").trim(), files };
      });
  }

  async lastChanges(paths: string[]): Promise<Map<string, LastChange>> {
    const result = new Map<string, LastChange>();
    if (paths.length === 0) return result;
    const dirs = [...new Set(paths.map((p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : p)))];
    const commits = await this.log({ paths: dirs, limit: 1000, withFiles: true });
    const wanted = new Set(paths);
    for (const commit of commits) {
      for (const file of commit.files ?? []) {
        if (wanted.has(file) && !result.has(file)) result.set(file, { date: commit.date, author: commit.author.name });
      }
      if (result.size === wanted.size) break;
    }
    return result;
  }

  async commitDetail(sha: string): Promise<CommitDetail | null> {
    const exists = await git(this.dir, ["cat-file", "-e", `${sha}^{commit}`]);
    if (exists.code !== 0) return null;
    const meta = await gitOk(this.dir, ["show", "-s", `--format=%H${SEP}%P${SEP}%an${SEP}%ae${SEP}%aI${SEP}%B`, sha]);
    const [full, parents, name, email, date, message] = meta.split(SEP);
    const parent = parents?.split(" ").filter(Boolean)[0] ?? null;
    const diffArgs = parent
      ? ["diff-tree", "-r", "-z", "--name-status", "-M", parent, full!]
      : ["diff-tree", "-r", "-z", "--name-status", "--root", full!];
    const raw = await gitOk(this.dir, diffArgs);
    const parts = raw.split("\0").filter(Boolean);
    const files: CommitFile[] = [];
    for (let i = 0; i < parts.length; i++) {
      const status = parts[i]!;
      if (/^[0-9a-f]{40}$/.test(status)) continue; // --root affiche d'abord le SHA
      if (status.startsWith("R")) {
        files.push({ status: "renamed", previousPath: parts[i + 1], path: parts[i + 2]! });
        i += 2;
      } else {
        const path = parts[++i]!;
        files.push({ path, status: status === "A" ? "added" : status === "D" ? "removed" : "modified" });
      }
    }
    return { sha: full!, parent, author: { name: name!, email: email! }, date: date!, message: (message ?? "").trim(), files };
  }

  async deployStatus(sha: string): Promise<DeployStatus> {
    try {
      const gitDir = await gitOk(this.dir, ["rev-parse", "--absolute-git-dir"]);
      const raw = await readFile(join(gitDir, "triaina-deploy.json"), "utf8");
      const all = JSON.parse(raw) as Record<string, DeployStatus>;
      const status = all[sha];
      if (status) return status;
      // Commit plus ancien que le dernier déploiement connu : considéré comme en ligne.
      return { state: "unknown" };
    } catch {
      return { state: "unknown" };
    }
  }
}
