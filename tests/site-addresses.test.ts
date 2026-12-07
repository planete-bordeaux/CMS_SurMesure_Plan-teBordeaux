import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createRepo, setupTestEnv } from "./helpers";
import type { Actor } from "@/server/access";
import type * as AccessModule from "@/server/access";
import type * as SiteStoreModule from "@/server/site-store";
import type * as SettingsModule from "@/server/services/settings";
import type * as PreviewModule from "@/server/services/preview";
import type * as DbModule from "@/lib/db/client";
import type * as SchemaModule from "@/lib/db/schema";

/**
 * Adresses d'un site : triaina.config.yml fait foi. Une adresse corrigée dans le dépôt remplace la copie faite
 * à la connexion ; le formulaire des réglages ne l'écrase pas ; un site injoignable est signalé clairement dans l'aperçu.
 */

let owner: Actor;
let editor: Actor;
let access: typeof AccessModule;
let siteStore: typeof SiteStoreModule;
let settings: typeof SettingsModule;
let preview: typeof PreviewModule;
let db: typeof DbModule.db;
let schema: typeof SchemaModule;
// Port 9 (discard) : fermé, la connexion est refusée tout de suite.
const DEAD = "http://127.0.0.1:9";

const row = async () => (await db.select().from(schema.site).where(eq(schema.site.slug, "site-a")))[0]!;

beforeAll(async () => {
  const { dir } = await setupTestEnv();
  const repo = createRepo(dir, "site-a");
  // Le développeur a corrigé l'adresse de prévisualisation dans le dépôt.
  const configPath = join(repo.repo, "triaina.config.yml");
  writeFileSync(configPath, readFileSync(configPath, "utf8").replace("preview_url: http://localhost:4321", `preview_url: ${DEAD}`));
  repo.git("commit", "-qam", "Adresse de prévisualisation corrigée");

  access = await import("@/server/access");
  siteStore = await import("@/server/site-store");
  settings = await import("@/server/services/settings");
  preview = await import("@/server/services/preview");
  ({ db } = await import("@/lib/db/client"));
  schema = await import("@/lib/db/schema");
  const mk = async (email: string): Promise<Actor> => {
    const id = crypto.randomUUID();
    await db.insert(schema.user).values({ id, email, name: email, emailVerified: true });
    return { id, email, name: email };
  };
  owner = await mk("owner@triaina.fr");
  editor = await mk("editrice@client.fr");
  const [org] = await db.insert(schema.organization).values({ name: "Triaina", slug: "triaina" }).returning();
  await db.insert(schema.organizationMember).values({ organizationId: org!.id, userId: owner.id, role: "owner" });
  // Copie faite à la connexion du site, avant la correction : elle ne doit plus masquer la configuration.
  const [site] = await db
    .insert(schema.site)
    .values({ organizationId: org!.id, slug: "site-a", name: "A", storeKind: "local", localPath: repo.repo, url: "https://ancienne.example", previewUrl: "https://beef-lodge.up.railway.app" })
    .returning();
  await db.insert(schema.siteMember).values({ siteId: site!.id, userId: editor.id, role: "editor" });
});

describe("adresses du site", () => {
  it("à l'ouverture du site, les adresses de la configuration remplacent l'ancienne copie du CMS", async () => {
    const opened = await siteStore.openSite(await access.requireSiteAccess(editor, "site-a"));
    expect(preview.previewBaseUrl(opened.access.site, opened.config)).toBe(DEAD);
    expect(await row()).toMatchObject({ url: "https://www.hotel-demo.fr", previewUrl: DEAD });
  });

  it("une adresse saisie dans les réglages remplace la configuration et le reste ; vider le champ la rend à la configuration", async () => {
    const form = { name: "A bis", url: "", accentColor: "", logoUrl: "" };
    await settings.updateSiteSettings(owner, "site-a", { ...form, previewUrl: "http://127.0.0.1:8" });
    expect(await row()).toMatchObject({ name: "A bis", url: "https://www.hotel-demo.fr", urlOverride: false, previewUrl: "http://127.0.0.1:8", previewUrlOverride: true });
    // L'ouverture du site ne touche pas à une adresse saisie.
    const opened = await siteStore.openSite(await access.requireSiteAccess(editor, "site-a"));
    expect(preview.previewBaseUrl(opened.access.site, opened.config)).toBe("http://127.0.0.1:8");
    expect((await row()).previewUrl).toBe("http://127.0.0.1:8");

    await settings.updateSiteSettings(owner, "site-a", { ...form, previewUrl: "" });
    expect(await row()).toMatchObject({ previewUrl: DEAD, previewUrlOverride: false });
  });

  it("aperçu : un site qui ne sert que « /fr/ » (404 sur « /fr ») s'affiche quand même", async () => {
    // Comme la préproduction du Vernet : pas de redirection de « /fr » vers « /fr/ ».
    const server = createServer((req, res) => {
      if (req.url === "/fr/") res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end("<html><body><h1>Bienvenue au Vernet</h1></body></html>");
      else res.writeHead(404, { "content-type": "text/html" }).end("<html><body>404</body></html>");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      await settings.updateSiteSettings(owner, "site-a", { name: "A", url: "", previewUrl: address, accentColor: "", logoUrl: "" });
      const token = preview.signPreviewToken("site-a", editor.id);
      const page = await preview.previewResponse(new Request(`http://localhost:3000/apercu/${token}/fr`, { headers: { "sec-fetch-dest": "iframe" } }), token);
      expect(page.status).toBe(200);
      const html = await page.text();
      expect(html).toContain("Bienvenue au Vernet");
      // Les liens relatifs de la page partent du dossier « /fr/ ».
      expect(html).toContain(`<base href="/apercu/${token}/fr/">`);
    } finally {
      server.close();
      await settings.updateSiteSettings(owner, "site-a", { name: "A", url: "", previewUrl: "", accentColor: "", logoUrl: "" });
    }
  });

  it("aperçu : un site injoignable est signalé clairement (adresse, code), sans faire attendre l'éditeur", async () => {
    const token = preview.signPreviewToken("site-a", editor.id);
    const request = (dest: string) => new Request(`http://localhost:3000/apercu/${token}/fr`, { headers: { "sec-fetch-dest": dest } });
    const page = await preview.previewResponse(request("iframe"), token);
    expect(page.status).toBe(502);
    const html = await page.text();
    expect(html).toContain('"unreachable":{"address":"http://127.0.0.1:9/fr","code":0,"source":"config"}');
    expect(html).toContain("Le site ne répond pas");
    // Une image ou un style manquant n'est pas « le site ne répond pas ».
    expect((await preview.previewResponse(request("image"), token)).status).toBe(404);
  });
});
