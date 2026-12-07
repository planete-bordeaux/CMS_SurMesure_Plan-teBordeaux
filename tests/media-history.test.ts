import { beforeAll, describe, expect, it } from "vitest";
import { setupTestEnv, createRepo } from "./helpers";
import type { Actor } from "@/server/access";
import type * as MediaModule from "@/server/services/media";
import type * as HistoryModule from "@/server/services/history";
import type * as ContentModule from "@/server/services/content";

let actors: Record<"owner" | "editor" | "viewer" | "other", Actor>;
let repo: ReturnType<typeof createRepo>;
let media: typeof MediaModule;
let history: typeof HistoryModule;
let content: typeof ContentModule;

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);

beforeAll(async () => {
  const { dir } = await setupTestEnv();
  repo = createRepo(dir, "site");
  const other = createRepo(dir, "other");
  media = await import("@/server/services/media");
  history = await import("@/server/services/history");
  content = await import("@/server/services/content");
  const { db } = await import("@/lib/db/client");
  const schema = await import("@/lib/db/schema");
  const mk = async (email: string, name: string): Promise<Actor> => {
    const id = crypto.randomUUID();
    await db.insert(schema.user).values({ id, email, name, emailVerified: true });
    return { id, email, name };
  };
  actors = {
    owner: await mk("owner@t.fr", "Owner"),
    editor: await mk("editor@t.fr", "Éditrice"),
    viewer: await mk("viewer@t.fr", "Lecteur"),
    other: await mk("other@t.fr", "Autre client"),
  };
  const [org] = await db.insert(schema.organization).values({ name: "T", slug: "t" }).returning();
  await db.insert(schema.organizationMember).values({ organizationId: org!.id, userId: actors.owner.id, role: "owner" });
  const [site] = await db.insert(schema.site).values({ organizationId: org!.id, slug: "site", name: "Site", storeKind: "local", localPath: repo.repo }).returning();
  const [site2] = await db.insert(schema.site).values({ organizationId: org!.id, slug: "other", name: "Other", storeKind: "local", localPath: other.repo }).returning();
  await db.insert(schema.siteMember).values([
    { siteId: site!.id, userId: actors.editor.id, role: "editor" },
    { siteId: site!.id, userId: actors.viewer.id, role: "viewer" },
    { siteId: site2!.id, userId: actors.other.id, role: "editor" },
  ]);
});

describe("médiathèque", () => {
  it("liste les médias avec leurs usages", async () => {
    const { items } = await media.listMedia(actors.editor, "site");
    const lac = items.find((i) => i.name === "lac-matin.webp");
    expect(lac?.publicPath).toBe("/assets/medias/lac-matin.webp");
    expect(lac?.usageCount).toBeGreaterThan(0);
    const usage = await media.mediaUsage(actors.editor, "site", "site/assets/medias/lac-matin.webp");
    expect(usage.map((u) => u.title)).toContain("Accueil");
  });

  it("accepte une image, refuse un faux fichier, nettoie un SVG", async () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>x</script><rect width="1" height="1"/></svg>');
    const result = await media.uploadMedia(actors.editor, "site", [
      { name: "Photo Été.png", bytes: PNG },
      { name: "virus.jpg", bytes: new TextEncoder().encode("#!/bin/sh\nrm -rf /") },
      { name: "logo.svg", bytes: svg },
    ]);
    expect(result.uploaded.map((u) => u.name)).toEqual(["photo-ete.png", "logo.svg"]);
    expect(result.rejected.map((r) => r.name)).toEqual(["virus.jpg"]);
    expect(repo.git("log", "-1", "--format=%an|%s")).toBe("Éditrice|Ajout de 2 médias");
    const stored = repo.git("show", "HEAD:site/assets/medias/logo.svg");
    expect(stored).not.toMatch(/script|onload/);
  });

  it("refuse les fichiers trop lourds", async () => {
    const big = new Uint8Array(11 * 1024 * 1024);
    big.set(PNG);
    const result = await media.uploadMedia(actors.editor, "site", [{ name: "grosse.png", bytes: big }]);
    expect(result.uploaded).toEqual([]);
    expect(result.rejected[0]?.reason).toContain("trop lourd");
  });

  it("interdit l'envoi aux lecteurs et aux autres clients", async () => {
    await expect(media.uploadMedia(actors.viewer, "site", [{ name: "a.png", bytes: PNG }])).rejects.toMatchObject({ code: "forbidden" });
    await expect(media.uploadMedia(actors.other, "site", [{ name: "a.png", bytes: PNG }])).rejects.toMatchObject({ code: "not_found" });
    await expect(media.listMedia(actors.other, "site")).rejects.toMatchObject({ code: "not_found" });
  });

  it("ne supprime pas un média utilisé, supprime un média inutilisé", async () => {
    const { items } = await media.listMedia(actors.editor, "site");
    const used = items.find((i) => i.name === "lac-matin.webp")!;
    await expect(media.deleteMedia(actors.editor, "site", { path: used.path, sha: used.sha })).rejects.toMatchObject({ code: "conflict" });
    const unused = items.find((i) => i.name === "photo-ete.png")!;
    await media.deleteMedia(actors.editor, "site", { path: unused.path, sha: unused.sha });
    expect((await media.listMedia(actors.editor, "site")).items.some((i) => i.name === "photo-ete.png")).toBe(false);
  });
});

describe("historique et restauration", () => {
  const PATH = "content/reglages.json";

  it("restaure une version (nouveau commit, contenu d'origine à l'octet près)", async () => {
    const original = repo.git("show", `HEAD:${PATH}`);
    const doc = await content.getDocument(actors.editor, "site", PATH);
    const values = structuredClone(doc.values);
    (values.coordonnees as Record<string, unknown>).telephone = "+33 9 99 99 99 99";
    const saved = await content.saveDocument(actors.editor, "site", { path: PATH, baseSha: doc.sha, values });
    expect(saved.status).toBe("saved");

    const { commits } = await history.siteHistory(actors.editor, "site");
    const firstVersion = commits.at(-1)!.sha;
    const diff = await history.commitDiff(actors.editor, "site", (saved as { commitSha: string }).commitSha);
    expect(diff.diffs[0]!.changes[0]).toMatchObject({ labels: ["Coordonnées", "Téléphone"], beforeText: "+33 4 50 00 00 00", afterText: "+33 9 99 99 99 99" });
    expect(diff.diffs[0]!.isCurrent).toBe(true);
    expect(diff.diffs[0]!.undoable).toBe(true);

    await history.restoreVersion(actors.editor, "site", { sha: firstVersion, path: PATH });
    expect(repo.git("show", `HEAD:${PATH}`)).toBe(original);
    expect(repo.git("log", "-1", "--format=%s")).toMatch(/^Restauration : Coordonnées et réglages — version du /);
    await expect(history.restoreVersion(actors.editor, "site", { sha: firstVersion, path: PATH })).rejects.toMatchObject({ message: expect.stringContaining("déjà identique") });
  });

  it("interdit la restauration aux lecteurs et aux autres clients", async () => {
    const { commits } = await history.siteHistory(actors.editor, "site");
    const sha = commits.at(-1)!.sha;
    await expect(history.restoreVersion(actors.viewer, "site", { sha, path: PATH })).rejects.toMatchObject({ code: "forbidden" });
    await expect(history.restoreVersion(actors.other, "site", { sha, path: PATH })).rejects.toMatchObject({ code: "not_found" });
    await expect(history.commitDiff(actors.other, "site", sha)).rejects.toMatchObject({ code: "not_found" });
  });
});
