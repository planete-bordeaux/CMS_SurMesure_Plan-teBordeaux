import "server-only";
import type { Site } from "@/lib/db/schema";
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
} from "@/lib/store/types";
import { deployStatusFrom, type CheckRun, type CommitStatus, type DeploymentSignal } from "./deploy-status";
import { installationClient, type GithubApi } from "./client";

/**
 * Dépôt GitHub via l'API :
 * - lecture : arbre Git récursif (un appel) puis blobs (mis en cache par SHA, immuables) ;
 * - écriture atomique : blobs → arbre → commit → mise à jour de la branche (sans forcer).
 *   Si la branche a avancé entre-temps sans toucher nos fichiers, on recommence sur la nouvelle tête.
 */

type TreeEntry = { path: string; sha: string; size: number; type: "blob" | "tree" | "commit"; mode: string };

const blobCache = new Map<string, Uint8Array>();
let blobCacheBytes = 0;
const BLOB_CACHE_LIMIT = 64 * 1024 * 1024;

const treeCache = new Map<string, Map<string, TreeEntry>>();
const commitTreeCache = new Map<string, string>();
const commitDetailCache = new Map<string, CommitDetail>();

function rememberBlob(sha: string, bytes: Uint8Array) {
  if (blobCache.has(sha)) return;
  blobCache.set(sha, bytes);
  blobCacheBytes += bytes.byteLength;
  // Éviction simple par ordre d'insertion.
  while (blobCacheBytes > BLOB_CACHE_LIMIT && blobCache.size > 0) {
    const [oldest, data] = blobCache.entries().next().value!;
    blobCache.delete(oldest);
    blobCacheBytes -= data.byteLength;
  }
}

function toBase64(bytes: Uint8Array) {
  return Buffer.from(bytes).toString("base64");
}

function fromBase64(value: string) {
  return new Uint8Array(Buffer.from(value, "base64"));
}

async function pool<T, R>(items: T[], size: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let index = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (index < items.length) {
        const i = index++;
        results[i] = await task(items[i]!);
      }
    }),
  );
  return results;
}

function isStatus(error: unknown, status: number) {
  return (error as { status?: number })?.status === status;
}

export class GitHubStore implements ContentStore {
  constructor(
    private readonly api: GithubApi,
    private readonly owner: string,
    private readonly repo: string,
    private readonly branch: string,
  ) {}

  private get base() {
    return { owner: this.owner, repo: this.repo };
  }

  private async wrap<T>(task: () => Promise<T>): Promise<T> {
    try {
      return await task();
    } catch (error) {
      if (isStatus(error, 404)) throw new StoreError("Dépôt ou fichier introuvable sur GitHub.", "not_found");
      if (isStatus(error, 401) || isStatus(error, 403)) {
        throw new StoreError("Accès GitHub refusé : vérifiez que la GitHub App est installée sur ce dépôt.", "unavailable");
      }
      throw error;
    }
  }

  async head(): Promise<CommitResult> {
    return this.wrap(async () => {
      const { data } = await this.api.request("GET /repos/{owner}/{repo}/branches/{branch}", { ...this.base, branch: this.branch });
      commitTreeCache.set(data.commit.sha, data.commit.commit.tree.sha);
      return { sha: data.commit.sha, date: data.commit.commit.committer?.date ?? data.commit.commit.author?.date ?? new Date().toISOString() };
    });
  }

  private async commitSha(ref?: string): Promise<string> {
    if (ref && /^[0-9a-f]{40}$/.test(ref)) return ref;
    return (await this.head()).sha;
  }

  private async treeOf(commitSha: string): Promise<Map<string, TreeEntry>> {
    const cached = treeCache.get(commitSha);
    if (cached) return cached;
    return this.wrap(async () => {
      let treeSha = commitTreeCache.get(commitSha);
      if (!treeSha) {
        const { data } = await this.api.request("GET /repos/{owner}/{repo}/git/commits/{commit_sha}", { ...this.base, commit_sha: commitSha });
        treeSha = data.tree.sha;
        commitTreeCache.set(commitSha, treeSha);
      }
      const { data } = await this.api.request("GET /repos/{owner}/{repo}/git/trees/{tree_sha}", { ...this.base, tree_sha: treeSha, recursive: "1" });
      if (data.truncated) throw new StoreError("Dépôt trop volumineux pour être lu en une fois.", "too_large");
      const map = new Map<string, TreeEntry>();
      for (const item of data.tree) {
        if (item.path && item.sha) map.set(item.path, { path: item.path, sha: item.sha, size: item.size ?? 0, type: item.type as TreeEntry["type"], mode: item.mode ?? "100644" });
      }
      if (treeCache.size > 50) treeCache.delete(treeCache.keys().next().value!);
      treeCache.set(commitSha, map);
      return map;
    });
  }

  async list(dir: string, ref?: string): Promise<FileEntry[]> {
    const tree = await this.treeOf(await this.commitSha(ref));
    const prefix = `${dir.replace(/\/+$/, "")}/`;
    return [...tree.values()].filter((e) => e.type === "blob" && e.path.startsWith(prefix)).map(({ path, sha, size }) => ({ path, sha, size }));
  }

  private async blob(sha: string): Promise<Uint8Array> {
    const cached = blobCache.get(sha);
    if (cached) return cached;
    return this.wrap(async () => {
      const { data } = await this.api.request("GET /repos/{owner}/{repo}/git/blobs/{file_sha}", { ...this.base, file_sha: sha });
      const bytes = data.encoding === "base64" ? fromBase64(data.content) : new TextEncoder().encode(data.content);
      rememberBlob(sha, bytes);
      return bytes;
    });
  }

  async read(path: string, ref?: string): Promise<StoredFile | null> {
    const [file] = await this.readMany([path], ref);
    return file ?? null;
  }

  async readMany(paths: string[], ref?: string): Promise<Array<StoredFile | null>> {
    if (paths.length === 0) return [];
    const tree = await this.treeOf(await this.commitSha(ref));
    return pool(paths, 8, async (path) => {
      const entry = tree.get(path);
      if (!entry || entry.type !== "blob") return null;
      return { path, sha: entry.sha, size: entry.size, bytes: await this.blob(entry.sha) };
    });
  }

  async commit(input: CommitInput): Promise<CommitResult> {
    return this.wrap(async () => {
      // Les blobs ne dépendent pas de la tête : on les crée une seule fois.
      const blobs = new Map<string, string>();
      await pool(
        input.changes.filter((c): c is { path: string; bytes: Uint8Array } => !("delete" in c)),
        4,
        async (change) => {
          const { data } = await this.api.request("POST /repos/{owner}/{repo}/git/blobs", { ...this.base, content: toBase64(change.bytes), encoding: "base64" });
          blobs.set(change.path, data.sha);
          rememberBlob(data.sha, change.bytes);
        },
      );

      for (let attempt = 0; attempt < 3; attempt++) {
        const { data: ref } = await this.api.request("GET /repos/{owner}/{repo}/git/ref/{ref}", { ...this.base, ref: `heads/${this.branch}` });
        const headSha = ref.object.sha;
        const tree = await this.treeOf(headSha);
        const conflicts = Object.entries(input.expected)
          .filter(([path, sha]) => (tree.get(path)?.sha ?? null) !== sha)
          .map(([path]) => path);
        if (conflicts.length) throw new ConflictError(conflicts, headSha);

        const { data: newTree } = await this.api.request("POST /repos/{owner}/{repo}/git/trees", {
          ...this.base,
          base_tree: commitTreeCache.get(headSha)!,
          tree: input.changes.map((change) =>
            "delete" in change
              ? { path: change.path, mode: "100644" as const, type: "blob" as const, sha: null }
              : { path: change.path, mode: "100644" as const, type: "blob" as const, sha: blobs.get(change.path)! },
          ),
        });
        const date = new Date().toISOString();
        const { data: commit } = await this.api.request("POST /repos/{owner}/{repo}/git/commits", {
          ...this.base,
          message: input.message,
          tree: newTree.sha,
          parents: [headSha],
          author: { name: input.author.name, email: input.author.email, date },
        });
        try {
          await this.api.request("PATCH /repos/{owner}/{repo}/git/refs/{ref}", { ...this.base, ref: `heads/${this.branch}`, sha: commit.sha, force: false });
        } catch (error) {
          // La branche a avancé (autre commit) : on recommence sur la nouvelle tête.
          if (isStatus(error, 422) || isStatus(error, 409)) continue;
          throw error;
        }
        commitTreeCache.set(commit.sha, newTree.sha);
        return { sha: commit.sha, date };
      }
      throw new StoreError("La branche est très sollicitée, réessayez dans un instant.");
    });
  }

  private async detail(sha: string): Promise<CommitDetail> {
    const cached = commitDetailCache.get(sha);
    if (cached) return cached;
    const { data } = await this.api.request("GET /repos/{owner}/{repo}/commits/{ref}", { ...this.base, ref: sha });
    const files: CommitFile[] = (data.files ?? []).map((f) => ({
      path: f.filename,
      status: f.status === "added" ? "added" : f.status === "removed" ? "removed" : f.status === "renamed" ? "renamed" : "modified",
      previousPath: f.previous_filename,
    }));
    const detail: CommitDetail = {
      sha: data.sha,
      parent: data.parents[0]?.sha ?? null,
      message: data.commit.message,
      author: { name: data.commit.author?.name ?? "?", email: data.commit.author?.email ?? "" },
      date: data.commit.author?.date ?? "",
      files,
    };
    if (commitDetailCache.size > 2000) commitDetailCache.delete(commitDetailCache.keys().next().value!);
    commitDetailCache.set(sha, detail);
    return detail;
  }

  private async listCommits(path: string | undefined, count: number): Promise<CommitSummary[]> {
    const out: CommitSummary[] = [];
    for (let page = 1; out.length < count && page <= 5; page++) {
      const { data } = await this.api.request("GET /repos/{owner}/{repo}/commits", {
        ...this.base,
        sha: this.branch,
        per_page: Math.min(100, count),
        page,
        ...(path ? { path } : {}),
      });
      for (const c of data) {
        out.push({
          sha: c.sha,
          message: c.commit.message,
          author: { name: c.commit.author?.name ?? "?", email: c.commit.author?.email ?? "" },
          date: c.commit.author?.date ?? "",
        });
      }
      if (data.length < Math.min(100, count)) break;
    }
    return out;
  }

  async log(query: LogQuery): Promise<CommitSummary[]> {
    return this.wrap(async () => {
      const wanted = query.limit + (query.skip ?? 0);
      const paths = query.paths?.length ? query.paths : [undefined];
      // Une requête par chemin (l'API n'en filtre qu'un), puis fusion par date.
      const lists = await pool(paths, 4, (path) => this.listCommits(path, wanted));
      const bySha = new Map<string, CommitSummary>();
      for (const list of lists) for (const c of list) bySha.set(c.sha, c);
      const commits = [...bySha.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(query.skip ?? 0, wanted);
      if (query.withFiles) {
        await pool(commits, 6, async (c) => {
          c.files = (await this.detail(c.sha)).files.map((f) => f.path);
        });
      }
      return commits;
    });
  }

  /** Dernière modification de chaque fichier : une requête GraphQL pour 40 fichiers. */
  async lastChanges(paths: string[]): Promise<Map<string, LastChange>> {
    const result = new Map<string, LastChange>();
    const batches: string[][] = [];
    for (let i = 0; i < paths.length; i += 40) batches.push(paths.slice(i, i + 40));
    await pool(batches, 3, async (batch) => {
      const fields = batch
        .map((path, i) => `f${i}: history(first: 1, path: ${JSON.stringify(path)}) { nodes { committedDate author { name } } }`)
        .join("\n");
      const query = `query($owner: String!, $name: String!, $ref: String!) { repository(owner: $owner, name: $name) { object(expression: $ref) { ... on Commit { ${fields} } } } }`;
      try {
        const { data } = await this.api.request("POST /graphql", { query, variables: { owner: this.owner, name: this.repo, ref: this.branch } });
        const object = (data as { data?: { repository?: { object?: Record<string, { nodes: Array<{ committedDate: string; author: { name: string } | null }> }> } } }).data?.repository?.object ?? {};
        batch.forEach((path, i) => {
          const node = object[`f${i}`]?.nodes?.[0];
          if (node) result.set(path, { date: node.committedDate, author: node.author?.name ?? "?" });
        });
      } catch (error) {
        console.error("Historique GraphQL indisponible", (error as Error).message);
      }
    });
    return result;
  }

  async commitDetail(sha: string): Promise<CommitDetail | null> {
    try {
      return await this.detail(sha);
    } catch (error) {
      if (isStatus(error, 404) || isStatus(error, 422)) return null;
      throw error;
    }
  }

  async deployStatus(sha: string): Promise<DeployStatus> {
    // Chaque source est facultative (ex. permission « Deployments » absente d'une ancienne installation).
    const [checks, statuses, deployments] = await Promise.allSettled([
      this.api.request("GET /repos/{owner}/{repo}/commits/{ref}/check-runs", { ...this.base, ref: sha, per_page: 50 }),
      this.api.request("GET /repos/{owner}/{repo}/commits/{ref}/status", { ...this.base, ref: sha }),
      this.deploymentsFor(sha),
    ]);
    if (checks.status === "rejected" && statuses.status === "rejected" && deployments.status === "rejected") return { state: "unknown" };
    return deployStatusFrom(
      checks.status === "fulfilled" ? (checks.value.data.check_runs as CheckRun[]) : [],
      statuses.status === "fulfilled" ? (statuses.value.data.statuses as CommitStatus[]) : [],
      deployments.status === "fulfilled" ? deployments.value : [],
    );
  }

  /** Déploiements GitHub du commit (Railway…) avec leur dernier état. */
  private async deploymentsFor(sha: string): Promise<DeploymentSignal[]> {
    const { data } = await this.api.request("GET /repos/{owner}/{repo}/deployments", { ...this.base, sha, per_page: 5 });
    const list = data as Array<{ id: number; environment: string; creator?: { login?: string } | null }>;
    return Promise.all(
      list.slice(0, 3).map(async (deployment) => {
        const { data: states } = await this.api.request("GET /repos/{owner}/{repo}/deployments/{deployment_id}/statuses", {
          ...this.base,
          deployment_id: deployment.id,
          per_page: 1,
        });
        const last = (states as Array<{ state: string; environment_url?: string | null; log_url?: string | null; target_url?: string | null; updated_at?: string }>)[0];
        return {
          environment: deployment.environment,
          state: last?.state ?? null,
          url: last?.environment_url || last?.log_url || last?.target_url || null,
          provider: deployment.creator?.login?.replace(/\[bot\]$/, "") ?? null,
          updatedAt: last?.updated_at,
        };
      }),
    );
  }
}

/** Fabrique utilisée par site-store.ts. */
export async function createGithubStore(site: Site): Promise<ContentStore> {
  if (!site.repoOwner || !site.repoName || !site.installationId) throw new StoreError("Site GitHub incomplet (dépôt ou installation manquant).", "invalid");
  return new GitHubStore(await installationClient(site.installationId), site.repoOwner, site.repoName, site.branch);
}
