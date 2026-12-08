import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { createRepo, setupTestEnv } from "./helpers";
import type { Actor } from "@/server/access";
import type * as PreviewModule from "@/server/services/preview";
import type * as LinksModule from "@/server/services/preview-links";

/**
 * Aperçu visuel : le jeton ne vaut que pour une personne et un site, les droits
 * sont revérifiés à chaque requête, et seul le dossier du site généré est lisible.
 */

let preview: typeof PreviewModule;
let links: typeof LinksModule;
let actors: Record<"editorA" | "editorB" | "removed", Actor>;
let removeMember: () => Promise<void>;

const request = (token: string, path: string) => new Request(`http://localhost:3000/apercu/${token}${path}`);

beforeAll(async () => {
  const { dir } = await setupTestEnv();
  const a = createRepo(dir, "site-a");
  const b = createRepo(dir, "site-b");

  // Site A : un site généré versionné dans site/, déclaré dans la config.
  const config = readFileSync(join(a.repo, "triaina.config.yml"), "utf8").replace("\ncontent:", "\npreview:\n  dir: site\n\ncontent:");
  writeFileSync(join(a.repo, "triaina.config.yml"), config);
  mkdirSync(join(a.repo, "site/fr"), { recursive: true });
  mkdirSync(join(a.repo, "site/css"), { recursive: true });
  writeFileSync(join(a.repo, "site/fr/index.html"), `<html><head><link rel="stylesheet" href="/css/site.css"></head><body><h1>Bienvenue</h1></body></html>`);
  writeFileSync(join(a.repo, "site/css/site.css"), `body{background:url(/assets/medias/fond.jpg)}`);
  writeFileSync(join(a.repo, "site/.secret"), "ne pas servir");
  a.git("add", "-A");
  a.git("commit", "-q", "-m", "Site généré");

  preview = await import("@/server/services/preview");
  links = await import("@/server/services/preview-links");
  const { db } = await import("@/lib/db/client");
  const schema = await import("@/lib/db/schema");
  const { and, eq } = await import("drizzle-orm");

  const mk = async (email: string): Promise<Actor> => {
    const id = crypto.randomUUID();
    await db.insert(schema.user).values({ id, email, name: email, emailVerified: true });
    return { id, email, name: email };
  };
  actors = { editorA: await mk("a@client-a.fr"), editorB: await mk("b@client-b.fr"), removed: await mk("ancien@client-a.fr") };
  const [org] = await db.insert(schema.organization).values({ name: "Triaina", slug: "triaina" }).returning();
  const [siteA] = await db.insert(schema.site).values({ organizationId: org!.id, slug: "site-a", name: "A", storeKind: "local", localPath: a.repo }).returning();
  const [siteB] = await db.insert(schema.site).values({ organizationId: org!.id, slug: "site-b", name: "B", storeKind: "local", localPath: b.repo }).returning();
  await db.insert(schema.siteMember).values([
    { siteId: siteA!.id, userId: actors.editorA.id, role: "editor" },
    { siteId: siteA!.id, userId: actors.removed.id, role: "viewer" },
    { siteId: siteB!.id, userId: actors.editorB.id, role: "editor" },
  ]);
  removeMember = async () => {
    await db.delete(schema.siteMember).where(and(eq(schema.siteMember.siteId, siteA!.id), eq(schema.siteMember.userId, actors.removed.id)));
  };
});

describe("aperçu visuel", () => {
  it("sert la page isolée, réécrite, avec le script d'aperçu", async () => {
    const token = preview.signPreviewToken("site-a", actors.editorA.id);
    const response = await preview.previewResponse(request(token, "/fr"), token);
    expect(response.status).toBe(200);
    const csp = response.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("sandbox allow-scripts");
    expect(csp).not.toContain("allow-same-origin");
    expect(csp).toContain("frame-ancestors http://localhost:3000");
    // Requêtes des scripts du site (index de recherche…) : seulement vers l'aperçu de ce site, sous son jeton.
    expect(csp).toContain(`connect-src http://localhost:3000/apercu/${token}/;`);
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    const html = await response.text();
    expect(html).toContain(`href="/apercu/${token}/css/site.css"`);
    expect(html).toContain(`<base href="/apercu/${token}/fr/">`);
    expect(html).toContain(`var CHANNEL = "triaina-preview"`);
  });

  it("sur l'origine d'aperçu dédiée (127.0.0.1), la page garde son origine ; ailleurs, origine opaque", async () => {
    const token = preview.signPreviewToken("site-a", actors.editorA.id);
    const dedicated = await preview.previewResponse(new Request(`http://127.0.0.1:3000/apercu/${token}/fr`, { headers: { host: "127.0.0.1:3000" } }), token);
    expect(dedicated.headers.get("content-security-policy")).toContain("sandbox allow-scripts allow-same-origin");
    const shared = await preview.previewResponse(request(token, "/fr"), token);
    expect(shared.headers.get("content-security-policy")).not.toContain("allow-same-origin");
  });

  it("derrière un proxy, connect-src vise l'adresse publique ; un échec n'autorise aucune requête", async () => {
    const token = preview.signPreviewToken("site-a", actors.editorA.id);
    const proxied = await preview.previewResponse(
      new Request(`http://localhost:3000/apercu/${token}/fr`, { headers: { host: "localhost:3000", "x-forwarded-host": "cms.exemple.fr", "x-forwarded-proto": "https" } }),
      token,
    );
    expect(proxied.headers.get("content-security-policy")).toContain(`connect-src https://cms.exemple.fr/apercu/${token}/;`);
    expect(preview.previewFailure().headers.get("content-security-policy")).toContain("connect-src 'none'");
  });

  it("réécrit les feuilles de style et sert les médias du dépôt", async () => {
    const token = preview.signPreviewToken("site-a", actors.editorA.id);
    const css = await preview.previewResponse(request(token, "/css/site.css"), token);
    expect(await css.text()).toBe(`body{background:url(/apercu/${token}/assets/medias/fond.jpg)}`);
    expect(css.headers.get("access-control-allow-origin")).toBe("*");
    const media = await preview.previewResponse(request(token, "/assets/medias/embleme-hotel-demo.svg"), token);
    expect(media.status).toBe(200);
    expect(media.headers.get("content-type")).toBe("image/svg+xml");
    expect(media.headers.get("content-security-policy")).toContain("sandbox");
  });

  it("refuse un jeton falsifié, expiré ou détourné vers un autre site", async () => {
    const token = preview.signPreviewToken("site-a", actors.editorA.id);
    const [body, sig] = token.split(".");
    const forged = `${Buffer.from(JSON.stringify({ s: "site-b", u: actors.editorA.id, e: Date.now() + 3_600_000 })).toString("base64url")}.${sig}`;
    for (const bad of [`${body}.AAAA${sig!.slice(4)}`, forged, "n-importe-quoi"]) {
      expect((await preview.previewResponse(request(bad, "/fr"), bad)).status).toBe(404);
    }
    expect(preview.readPreviewToken(token, Date.now() + 9 * 3_600_000)).toBeNull();
  });

  it("un jeton ne vit qu'1 à 2 h : expiré ou rejoué plus tard, il ne sert plus à rien (404)", async () => {
    const now = Date.now();
    const lifetime = preview.previewTokenExpiry(now) - now;
    expect(lifetime).toBeGreaterThan(3_600_000);
    expect(lifetime).toBeLessThanOrEqual(2 * 3_600_000);

    const token = preview.signPreviewToken("site-a", actors.editorA.id, now);
    expect(preview.readPreviewToken(token, now + 59 * 60_000)).not.toBeNull();
    expect(preview.readPreviewToken(token, now + 3 * 3_600_000)).toBeNull();

    // Un jeton émis il y a 3 h (copié d'un historique, d'un journal…) est refusé comme un faux.
    const old = preview.signPreviewToken("site-a", actors.editorA.id, now - 3 * 3_600_000);
    const response = await preview.previewResponse(request(old, "/fr"), old);
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("Bienvenue");
    const fresh = preview.signPreviewToken("site-a", actors.editorA.id, now);
    expect((await preview.previewResponse(request(fresh, "/fr"), fresh)).status).toBe(200);
  });

  it("le renouvellement du jeton revérifie l'accès au site", async () => {
    const renewed = await preview.renewPreviewToken(actors.editorA, "site-a");
    const token = renewed.prefix.replace("/apercu/", "");
    expect(preview.readPreviewToken(token)).toEqual({ site: "site-a", user: actors.editorA.id });
    expect(renewed.expiresAt).toBeGreaterThan(Date.now() + 3_600_000 - 1000);
    await expect(preview.renewPreviewToken(actors.editorB, "site-a")).rejects.toMatchObject({ code: "not_found" });
  });

  it("un éditeur du site B ne voit pas le site A, même avec un jeton signé", async () => {
    const token = preview.signPreviewToken("site-a", actors.editorB.id);
    const response = await preview.previewResponse(request(token, "/fr"), token);
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("Bienvenue");
  });

  it("un membre retiré perd l'aperçu immédiatement", async () => {
    const token = preview.signPreviewToken("site-a", actors.removed.id);
    expect((await preview.previewResponse(request(token, "/fr"), token)).status).toBe(200);
    await removeMember();
    expect((await preview.previewResponse(request(token, "/fr"), token)).status).toBe(404);
  });

  it("ne sert ni fichier caché, ni fichier hors du dossier du site généré", async () => {
    const token = preview.signPreviewToken("site-a", actors.editorA.id);
    for (const path of ["/.secret", "/../triaina.config.yml", "/%2e%2e/triaina.config.yml", "/../content/reglages.json"]) {
      const response = await preview.previewResponse(request(token, path), token);
      const text = await response.text();
      expect(response.status, path).toBe(404);
      expect(text).not.toContain("ne pas servir");
      expect(text).not.toContain("content:");
    }
  });

  it("un lien de l'aperçu ouvre la page correspondante dans l'éditeur", async () => {
    const open = (path: string) => links.resolvePreviewLink(actors.editorA, "site-a", path);
    expect(await open("/fr/")).toBe("/sites/site-a/contenu/pages/fr/accueil");
    expect(await open("/fr")).toBe("/sites/site-a/contenu/pages/fr/accueil");
    expect(await open("/fr/chambres/?promo=1#suites")).toBe("/sites/site-a/contenu/pages/fr/chambres");
    expect(await open("/en/rooms")).toBe("/sites/site-a/contenu/pages/en/chambres");
    expect(await open("/fr/page-inconnue")).toBeNull();
    await expect(links.resolvePreviewLink(actors.editorB, "site-a", "/fr/")).rejects.toThrow();
  });
});
