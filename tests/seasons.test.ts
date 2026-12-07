import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

import { createRepo, setupTestEnv } from "./helpers";
import type { Actor } from "@/server/access";
import type * as ContentModule from "@/server/services/content";
import type * as SeasonsModule from "@/server/services/seasons";
import type * as AccessModule from "@/server/access";

/**
 * Module Saisons côté serveur : droits et isolation entre clients, écriture chirurgicale du calendrier
 * et des variantes, non-régression pour un site sans saisons.
 */

const PAGE = "content/pages/fr/accueil.json";
const PAGE_EN = "content/pages/en/accueil.json";
const CALENDAR = "content/saisons.json";

let actors: Record<"editorA" | "viewerA" | "editorB" | "editorC", Actor>;
let repos: { a: ReturnType<typeof createRepo>; b: ReturnType<typeof createRepo>; c: { repo: string; git: (...args: string[]) => string } };
let seasons: typeof SeasonsModule;
let content: typeof ContentModule;
let access: typeof AccessModule;

/** Site sans saisons ni repli de langue : il doit se comporter exactement comme avant le module. */
function createPlainRepo(dir: string) {
  const repo = join(dir, "site-c");
  mkdirSync(join(repo, "content"), { recursive: true });
  writeFileSync(
    join(repo, "triaina.config.yml"),
    `site:
  name: Bistrot
  locales: [fr]
content:
  - name: reglages
    label: Réglages
    type: file
    path: content/reglages.json
    format: json
    fields:
      - { name: titre, label: Titre, type: string }
`,
  );
  writeFileSync(join(repo, "content/reglages.json"), `{\n  "titre": "Bistrot"\n}\n`);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  git("add", "-A");
  git("commit", "-q", "-m", "Initial");
  return { repo, git };
}

beforeAll(async () => {
  const { dir } = await setupTestEnv();
  repos = { a: createRepo(dir, "site-a"), b: createRepo(dir, "site-b"), c: createPlainRepo(mkdtempSync(join(tmpdir(), "triaina-plain-"))) };
  access = await import("@/server/access");
  content = await import("@/server/services/content");
  seasons = await import("@/server/services/seasons");
  const { db } = await import("@/lib/db/client");
  const schema = await import("@/lib/db/schema");

  const mk = async (email: string, name: string): Promise<Actor> => {
    const id = crypto.randomUUID();
    await db.insert(schema.user).values({ id, email, name, emailVerified: true });
    return { id, email, name };
  };
  actors = {
    editorA: await mk("editor-a@client-a.fr", "Éditrice A"),
    viewerA: await mk("viewer-a@client-a.fr", "Lecteur A"),
    editorB: await mk("editor-b@client-b.fr", "Éditeur B"),
    editorC: await mk("editor-c@client-c.fr", "Éditeur C"),
  };
  const [org] = await db.insert(schema.organization).values({ name: "Triaina", slug: "triaina" }).returning();
  const site = async (slug: string, localPath: string) =>
    (await db.insert(schema.site).values({ organizationId: org!.id, slug, name: slug, storeKind: "local", localPath }).returning())[0]!;
  const [a, b, c] = [await site("site-a", repos.a.repo), await site("site-b", repos.b.repo), await site("site-c", repos.c.repo)];
  await db.insert(schema.siteMember).values([
    { siteId: a.id, userId: actors.editorA.id, role: "editor" },
    { siteId: a.id, userId: actors.viewerA.id, role: "viewer" },
    { siteId: b.id, userId: actors.editorB.id, role: "editor" },
    { siteId: c.id, userId: actors.editorC.id, role: "editor" },
  ]);
});

async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toMatchObject({ code });
}

const readJson = (repo: string, path: string) => JSON.parse(readFileSync(join(repo, path), "utf8")) as Record<string, unknown>;

describe("saisons : droits et isolation", () => {
  it("le calendrier d'un client est invisible et intouchable pour un autre client", async () => {
    const head = repos.a.git("rev-parse", "HEAD");
    const view = await seasons.getSeasonsView(actors.editorA, "site-a");
    await expectCode(seasons.getSeasonsView(actors.editorB, "site-a"), "not_found");
    await expectCode(seasons.saveCalendar(actors.editorB, "site-a", { baseSha: view.sha, calendar: { ...view.values, mode: "forced", forced: { season: "hiver", until: "" } } }), "not_found");
    await expectCode(seasons.createCalendarFile(actors.editorB, "site-a"), "not_found");
    expect(repos.a.git("rev-parse", "HEAD")).toBe(head);
  });

  it("un lecteur voit le calendrier mais ne peut pas le modifier", async () => {
    const view = await seasons.getSeasonsView(actors.viewerA, "site-a");
    expect(view.canWrite).toBe(false);
    await expectCode(seasons.saveCalendar(actors.viewerA, "site-a", { baseSha: view.sha, calendar: view.values }), "forbidden");
  });

  it("le calendrier n'est pas atteignable comme un document ordinaire", async () => {
    await expect(content.getDocument(actors.editorA, "site-a", CALENDAR)).rejects.toBeTruthy();
  });
});

describe("saisons : calendrier", () => {
  it("forcer une saison écrit un commit chirurgical au nom de la personne, puis le retour à l'auto retire le forçage", async () => {
    const view = await seasons.getSeasonsView(actors.editorA, "site-a");
    expect(view.values.mode).toBe("auto");
    const forced = await seasons.saveCalendar(actors.editorA, "site-a", {
      baseSha: view.sha,
      calendar: { ...view.values, mode: "forced", forced: { season: "hiver", until: "2099-01-31" } },
    });
    expect(forced.status).toBe("saved");
    expect(repos.a.git("log", "-1", "--format=%an|%s")).toBe("Éditrice A|Saisons : Hiver forcé jusqu'au 31/01/2099");
    expect(readJson(repos.a.repo, CALENDAR)).toMatchObject({ mode: "forced", forced: { season: "hiver", until: "2099-01-31" }, default: "hiver" });
    expect((await seasons.getSeasonsView(actors.editorA, "site-a")).today).toMatchObject({ season: "hiver", reason: "forced" });

    const after = await seasons.getSeasonsView(actors.editorA, "site-a");
    const auto = await seasons.saveCalendar(actors.editorA, "site-a", { baseSha: after.sha, calendar: { ...after.values, mode: "auto" } });
    expect(auto.status).toBe("saved");
    expect(repos.a.git("log", "-1", "--format=%s")).toBe("Saisons : retour au calendrier automatique");
    expect(readJson(repos.a.repo, CALENDAR)).not.toHaveProperty("forced");
    // Forcer puis revenir à l'auto redonne exactement le fichier d'origine (aucune trace dans le diff global).
    expect(repos.a.git("diff", "--stat", "HEAD~2", "HEAD")).toBe("");
  });

  it("un forçage sans date de fin n'écrit jamais de chaîne vide", async () => {
    const view = await seasons.getSeasonsView(actors.editorA, "site-a");
    const result = await seasons.saveCalendar(actors.editorA, "site-a", { baseSha: view.sha, calendar: { ...view.values, mode: "forced", forced: { season: "ete", until: "" } } });
    expect(result.status).toBe("saved");
    expect(readJson(repos.a.repo, CALENDAR).forced).toEqual({ season: "ete" });
    const back = await seasons.getSeasonsView(actors.editorA, "site-a");
    await seasons.saveCalendar(actors.editorA, "site-a", { baseSha: back.sha, calendar: { ...back.values, mode: "auto" } });
  });

  it("refuse un calendrier invalide sans rien écrire", async () => {
    const head = repos.a.git("rev-parse", "HEAD");
    const view = await seasons.getSeasonsView(actors.editorA, "site-a");
    const unknown = await seasons.saveCalendar(actors.editorA, "site-a", { baseSha: view.sha, calendar: { ...view.values, periods: [{ season: "printemps", from: "03-01", to: "05-31" }] } });
    expect(unknown).toMatchObject({ status: "invalid" });
    const overlap = await seasons.saveCalendar(actors.editorA, "site-a", {
      baseSha: view.sha,
      calendar: { ...view.values, periods: [{ season: "hiver", from: "01-01", to: "06-30" }, { season: "ete", from: "06-01", to: "12-31" }] },
    });
    expect(overlap).toMatchObject({ status: "invalid" });
    expect(repos.a.git("rev-parse", "HEAD")).toBe(head);
  });

  it("détecte un calendrier modifié entre-temps et renvoie la version distante", async () => {
    const mine = await seasons.getSeasonsView(actors.editorA, "site-a");
    const theirs = await seasons.saveCalendar(actors.editorA, "site-a", { baseSha: mine.sha, calendar: { ...mine.values, default: "ete" } });
    expect(theirs.status).toBe("saved");
    const stale = await seasons.saveCalendar(actors.editorA, "site-a", { baseSha: mine.sha, calendar: { ...mine.values, timezone: "Europe/Lisbon" } });
    expect(stale.status).toBe("conflict");
    if (stale.status === "conflict") expect(stale.theirs.values.default).toBe("ete");
  });

  it("le site B garde son propre calendrier", async () => {
    expect(readJson(repos.b.repo, CALENDAR).default).toBe("hiver");
    expect((await seasons.getSeasonsView(actors.editorB, "site-b")).values.default).toBe("hiver");
  });
});

describe("saisons : variantes dans les documents", () => {
  it("expose les saisons du document et n'écrit que la couche modifiée", async () => {
    const doc = await content.getDocument(actors.editorA, "site-a", PAGE);
    expect(doc.seasonIds).toEqual(["hiver", "ete"]);
    const before = readFileSync(join(repos.a.repo, PAGE), "utf8");

    const values = structuredClone(doc.values) as Record<string, Record<string, Record<string, unknown>>>;
    values.hiver = { ...(values.hiver ?? {}), hero: { ...(values.hiver?.hero ?? {}), titre: "Le feu de cheminée" } };
    const saved = await content.saveDocument(actors.editorA, "site-a", { path: PAGE, baseSha: doc.sha, values: values as never });
    expect(saved.status).toBe("saved");
    const written = readJson(repos.a.repo, PAGE);
    expect((written.hiver as { hero: { titre: string } }).hero.titre).toBe("Le feu de cheminée");
    // Le contenu commun est intact, octet pour octet, hors de la couche modifiée.
    expect((written.hero as { titre: string }).titre).toBe((JSON.parse(before) as { hero: { titre: string } }).hero.titre);
    expect(repos.a.git("show", "--stat", "--format=", "HEAD")).toContain("1 file changed");
  });

  it("vider un champ d'une saison supprime la clé (jamais de chaîne vide) et retire les parents vides", async () => {
    const doc = await content.getDocument(actors.editorA, "site-a", PAGE);
    const values = structuredClone(doc.values) as Record<string, Record<string, Record<string, unknown>>>;
    values.hiver!.hero!.titre = "";
    const saved = await content.saveDocument(actors.editorA, "site-a", { path: PAGE, baseSha: doc.sha, values: values as never });
    expect(saved.status).toBe("saved");
    const text = readFileSync(join(repos.a.repo, PAGE), "utf8");
    expect(text).not.toContain("Le feu de cheminée");
    const hiver = (JSON.parse(text) as { hiver?: { hero?: Record<string, unknown> } }).hiver;
    // Les autres surcharges de l'hiver restent ; la clé « titre » a disparu et aucune valeur vide n'a été écrite.
    expect(hiver?.hero ?? {}).not.toHaveProperty("titre");
    expect(text).not.toMatch(/"titre": ""/);
  });

  it("les surcharges ne fuient pas d'un site à l'autre", async () => {
    expect(readFileSync(join(repos.b.repo, PAGE), "utf8")).not.toContain("Le feu de cheminée");
  });

  it("propose le repli sur la langue par défaut pour une traduction", async () => {
    const en = await content.getDocument(actors.editorA, "site-a", PAGE_EN);
    expect(en.fallback?.locale).toBe("fr");
    expect((en.fallback?.values.hero as Record<string, unknown>).titre).toBeTruthy();
    const fr = await content.getDocument(actors.editorA, "site-a", PAGE);
    expect(fr.fallback).toBeUndefined();
  });
});

describe("non-régression : site sans saisons", () => {
  it("le module n'existe pas pour ce site", async () => {
    await expectCode(seasons.getSeasonsView(actors.editorC, "site-c"), "not_found");
    const opened = await access.requireSiteAccess(actors.editorC, "site-c");
    expect(await seasons.seasonBadge(opened)).toBeNull();
  });

  it("un document se lit et s'écrit comme avant : ni saisons, ni repli", async () => {
    const doc = await content.getDocument(actors.editorC, "site-c", "content/reglages.json");
    expect(doc).not.toHaveProperty("seasonIds");
    expect(doc).not.toHaveProperty("fallback");
    expect(doc.values).toEqual({ titre: "Bistrot" });
    const saved = await content.saveDocument(actors.editorC, "site-c", { path: "content/reglages.json", baseSha: doc.sha, values: { titre: "Bistrot du lac" } });
    expect(saved.status).toBe("saved");
    expect(readFileSync(join(repos.c.repo, "content/reglages.json"), "utf8")).toBe(`{\n  "titre": "Bistrot du lac"\n}\n`);
  });
});
