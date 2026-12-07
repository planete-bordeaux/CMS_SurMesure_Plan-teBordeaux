import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { GitHubStore } from "./github-store";
import { deployStatusFrom } from "./deploy-status";
import type { GithubApi } from "./client";
import { ConflictError } from "@/lib/store/types";

/**
 * Faux GitHub en mémoire : implémente les routes utilisées par GitHubStore,
 * avec la même sémantique (SHA de blobs Git, mise à jour de ref sans forcer → 422).
 */
class FakeGithub {
  blobs = new Map<string, Buffer>();
  trees = new Map<string, Map<string, string>>();
  commits = new Map<string, { tree: string; parents: string[]; message: string; author: { name: string; email: string; date: string } }>();
  ref = "";
  calls: string[] = [];
  /** Simule un commit concurrent juste avant la prochaine mise à jour de ref. */
  raceOnce = false;

  static sha(kind: string, content: Buffer | string) {
    const data = Buffer.from(content);
    return createHash("sha1").update(`${kind} ${data.length}\0`).update(data).digest("hex");
  }

  addBlob(content: Buffer | string) {
    const sha = FakeGithub.sha("blob", content);
    this.blobs.set(sha, Buffer.from(content));
    return sha;
  }

  addCommit(files: Record<string, string>, parent?: string, message = "init") {
    const tree = new Map(Object.entries(files).map(([path, content]) => [path, this.addBlob(content)]));
    const treeSha = FakeGithub.sha("tree", JSON.stringify([...tree]));
    this.trees.set(treeSha, tree);
    const commitSha = FakeGithub.sha("commit", `${treeSha}${parent ?? ""}${message}${Math.random()}`);
    this.commits.set(commitSha, { tree: treeSha, parents: parent ? [parent] : [], message, author: { name: "Init", email: "init@x", date: "2026-01-01T00:00:00Z" } });
    return commitSha;
  }

  api: GithubApi = {
    request: (async (route: string, params: Record<string, unknown>) => {
      this.calls.push(route);
      const commit = (sha: string) => this.commits.get(sha)!;
      switch (route) {
        case "GET /repos/{owner}/{repo}/branches/{branch}": {
          const c = commit(this.ref);
          return { data: { commit: { sha: this.ref, commit: { tree: { sha: c.tree }, committer: { date: c.author.date } } } } };
        }
        case "GET /repos/{owner}/{repo}/git/ref/{ref}":
          return { data: { object: { sha: this.ref } } };
        case "GET /repos/{owner}/{repo}/git/commits/{commit_sha}":
          return { data: { tree: { sha: commit(params.commit_sha as string).tree } } };
        case "GET /repos/{owner}/{repo}/git/trees/{tree_sha}": {
          const tree = this.trees.get(params.tree_sha as string)!;
          return { data: { truncated: false, tree: [...tree].map(([path, sha]) => ({ path, sha, type: "blob", mode: "100644", size: this.blobs.get(sha)!.length })) } };
        }
        case "GET /repos/{owner}/{repo}/git/blobs/{file_sha}":
          return { data: { encoding: "base64", content: this.blobs.get(params.file_sha as string)!.toString("base64") } };
        case "POST /repos/{owner}/{repo}/git/blobs":
          return { data: { sha: this.addBlob(Buffer.from(params.content as string, "base64")) } };
        case "POST /repos/{owner}/{repo}/git/trees": {
          const base = new Map(this.trees.get(params.base_tree as string)!);
          for (const item of params.tree as Array<{ path: string; sha: string | null }>) {
            if (item.sha === null) base.delete(item.path);
            else base.set(item.path, item.sha);
          }
          const sha = FakeGithub.sha("tree", JSON.stringify([...base]));
          this.trees.set(sha, base);
          return { data: { sha } };
        }
        case "POST /repos/{owner}/{repo}/git/commits": {
          const sha = FakeGithub.sha("commit", `${params.tree}${params.message}${Math.random()}`);
          this.commits.set(sha, { tree: params.tree as string, parents: params.parents as string[], message: params.message as string, author: params.author as never });
          return { data: { sha } };
        }
        case "PATCH /repos/{owner}/{repo}/git/refs/{ref}": {
          if (this.raceOnce) {
            this.raceOnce = false;
            const tree = Object.fromEntries([...this.trees.get(commit(this.ref).tree)!].map(([p, s]) => [p, this.blobs.get(s)!.toString()]));
            this.ref = this.addCommit({ ...tree, "autre.txt": "concurrent" }, this.ref, "concurrent");
          }
          if (!(params.sha && commit(params.sha as string).parents.includes(this.ref))) {
            throw Object.assign(new Error("Update is not a fast forward"), { status: 422 });
          }
          this.ref = params.sha as string;
          return { data: {} };
        }
        default:
          throw new Error(`Route non simulée : ${route}`);
      }
    }) as unknown as GithubApi["request"],
  };
}

let gh: FakeGithub;
let store: GitHubStore;
const author = { name: "Claire", email: "claire@hotel.fr" };
const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b?: Uint8Array) => new TextDecoder().decode(b);

beforeEach(() => {
  gh = new FakeGithub();
  gh.ref = gh.addCommit({ "content/reglages.json": '{"tel":"01"}\n', "content/pages/fr/accueil.json": "{}\n", "README.md": "x" });
  store = new GitHubStore(gh.api, "triaina", "hotel", "main");
});

describe("GitHubStore", () => {
  it("lit l'arbre et les fichiers (SHA identiques à git)", async () => {
    expect((await store.list("content/pages/fr")).map((f) => f.path)).toEqual(["content/pages/fr/accueil.json"]);
    const file = await store.read("content/reglages.json");
    expect(dec(file?.bytes)).toBe('{"tel":"01"}\n');
    expect(file?.sha).toBe(FakeGithub.sha("blob", '{"tel":"01"}\n'));
    expect(await store.read("absent.json")).toBeNull();
  });

  it("commite plusieurs fichiers en un seul commit (blobs → arbre → commit → ref)", async () => {
    const current = await store.read("content/reglages.json");
    const result = await store.commit({
      message: "Mise à jour",
      author,
      changes: [
        { path: "content/reglages.json", bytes: enc('{"tel":"02"}\n') },
        { path: "site/assets/medias/a.webp", bytes: new Uint8Array([1, 2]) },
        { path: "content/pages/fr/accueil.json", delete: true },
      ],
      expected: { "content/reglages.json": current!.sha },
    });
    expect(gh.ref).toBe(result.sha);
    expect(dec((await store.read("content/reglages.json"))?.bytes)).toBe('{"tel":"02"}\n');
    expect(await store.read("content/pages/fr/accueil.json")).toBeNull();
    expect(gh.commits.get(result.sha)?.author).toMatchObject(author);
    expect(gh.calls.filter((c) => c.startsWith("PATCH"))).toHaveLength(1);
  });

  it("détecte un conflit si le fichier a changé", async () => {
    await expect(
      store.commit({ message: "x", author, changes: [{ path: "content/reglages.json", bytes: enc("{}") }], expected: { "content/reglages.json": "0".repeat(40) } }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("recommence sur la nouvelle tête si la branche a avancé sans toucher nos fichiers", async () => {
    const current = await store.read("content/reglages.json");
    gh.raceOnce = true;
    const result = await store.commit({
      message: "Ma modification",
      author,
      changes: [{ path: "content/reglages.json", bytes: enc('{"tel":"03"}\n') }],
      expected: { "content/reglages.json": current!.sha },
    });
    expect(gh.ref).toBe(result.sha);
    // Le commit concurrent est conservé.
    expect(dec((await store.read("autre.txt"))?.bytes)).toBe("concurrent");
    expect(gh.calls.filter((c) => c.startsWith("PATCH"))).toHaveLength(2);
  });
});

describe("statut de publication (Railway : API Deployments)", () => {
  it("suit le dernier état du déploiement et donne l'adresse du site", () => {
    const railway = (state: string | null) => [{ environment: "production", state, url: "https://hotelvernet-production.up.railway.app", provider: "railway-app" }];
    expect(deployStatusFrom([], [], railway(null)).state).toBe("pending");
    expect(deployStatusFrom([], [], railway("in_progress")).state).toBe("pending");
    expect(deployStatusFrom([], [], railway("success"))).toMatchObject({ state: "success", url: "https://hotelvernet-production.up.railway.app", provider: "railway-app" });
    expect(deployStatusFrom([], [], railway("failure")).state).toBe("failure");
    // Un déploiement remplacé (inactive) ne compte plus : on revient aux autres signaux.
    expect(deployStatusFrom([], [], railway("inactive")).state).toBe("unknown");
  });
});

describe("statut de publication", () => {
  it("combine check runs et statuses", () => {
    expect(deployStatusFrom([], [])).toEqual({ state: "unknown" });
    expect(deployStatusFrom([{ name: "Cloudflare Pages", status: "in_progress", conclusion: null, details_url: "https://dash" }], []).state).toBe("pending");
    expect(
      deployStatusFrom([{ name: "Cloudflare Pages", status: "completed", conclusion: "success", details_url: "https://dash" }], []),
    ).toMatchObject({ state: "success", url: "https://dash" });
    expect(deployStatusFrom([], [{ state: "failure", context: "Vercel", target_url: "https://vercel.com/x" }])).toMatchObject({ state: "failure", url: "https://vercel.com/x" });
    // Un test CI qui échoue ne rend pas la publication « en échec » si l'hébergeur a réussi.
    expect(
      deployStatusFrom(
        [
          { name: "tests", status: "completed", conclusion: "failure" },
          { name: "Cloudflare Pages", status: "completed", conclusion: "success", details_url: "https://ok" },
        ],
        [],
      ).state,
    ).toBe("success");
  });
});
