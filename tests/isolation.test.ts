import { beforeAll, describe, expect, it } from "vitest";

import { setupTestEnv, createRepo } from "./helpers";
import type { Actor } from "@/server/access";
import type * as AccessModule from "@/server/access";
import type * as ContentModule from "@/server/services/content";
import type * as MembersModule from "@/server/services/members";
import type * as PreviewModule from "@/server/services/preview";
import type * as SettingsModule from "@/server/services/settings";

/**
 * Preuves d'isolation multi-clients : un éditeur du site A ne peut ni lire
 * ni écrire le site B, un lecteur ne peut pas écrire, et le garde-fou des
 * chemins s'applique à travers les services.
 */

let actors: Record<"owner" | "editorA" | "viewerA" | "editorB" | "stranger", Actor>;
let repos: { a: ReturnType<typeof createRepo>; b: ReturnType<typeof createRepo> };

// Import dynamique : la base doit être configurée avant le chargement des modules.
let access: typeof AccessModule;
let content: typeof ContentModule;
let members: typeof MembersModule;
let preview: typeof PreviewModule;
let settings: typeof SettingsModule;

beforeAll(async () => {
  const { dir } = await setupTestEnv();
  repos = { a: createRepo(dir, "site-a"), b: createRepo(dir, "site-b") };
  access = await import("@/server/access");
  content = await import("@/server/services/content");
  members = await import("@/server/services/members");
  preview = await import("@/server/services/preview");
  settings = await import("@/server/services/settings");
  const { db } = await import("@/lib/db/client");
  const schema = await import("@/lib/db/schema");

  const mk = async (email: string, name: string): Promise<Actor> => {
    const id = crypto.randomUUID();
    await db.insert(schema.user).values({ id, email, name, emailVerified: true });
    return { id, email, name };
  };
  actors = {
    owner: await mk("owner@triaina.fr", "Owner"),
    editorA: await mk("editor-a@client-a.fr", "Éditrice A"),
    viewerA: await mk("viewer-a@client-a.fr", "Lecteur A"),
    editorB: await mk("editor-b@client-b.fr", "Éditeur B"),
    stranger: await mk("inconnu@exemple.fr", "Inconnu"),
  };
  const [org] = await db.insert(schema.organization).values({ name: "Triaina", slug: "triaina" }).returning();
  await db.insert(schema.organizationMember).values({ organizationId: org!.id, userId: actors.owner.id, role: "owner" });
  const [siteA] = await db
    .insert(schema.site)
    .values({ organizationId: org!.id, slug: "site-a", name: "Site A", storeKind: "local", localPath: repos.a.repo })
    .returning();
  const [siteB] = await db
    .insert(schema.site)
    .values({ organizationId: org!.id, slug: "site-b", name: "Site B", storeKind: "local", localPath: repos.b.repo })
    .returning();
  await db.insert(schema.siteMember).values([
    { siteId: siteA!.id, userId: actors.editorA.id, role: "editor" },
    { siteId: siteA!.id, userId: actors.viewerA.id, role: "viewer" },
    { siteId: siteB!.id, userId: actors.editorB.id, role: "editor" },
  ]);
});

const PAGE = "content/pages/fr/accueil.json";

async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toMatchObject({ code });
}

describe("isolation entre clients", () => {
  it("un seul garde d'accès, testé ici : aucune autre fonction « require… » non éprouvée", () => {
    // Un garde ajouté sans test d'isolation (comme l'ancien requireOrgRole, jamais appelé) doit d'abord passer par ici.
    const guards = Object.keys(access).filter((name) => name.startsWith("require"));
    expect(guards).toEqual(["requireSiteAccess"]);
  });

  it("chaque personne ne voit que ses sites", async () => {
    const names = async (a: Actor) => (await access.listAccessibleSites(a)).map((s) => s.site.slug);
    expect(await names(actors.editorA)).toEqual(["site-a"]);
    expect(await names(actors.editorB)).toEqual(["site-b"]);
    expect(await names(actors.stranger)).toEqual([]);
    expect(await names(actors.owner)).toEqual(["site-a", "site-b"]);
  });

  it("un éditeur du site A ne peut pas lire le site B", async () => {
    expect(await access.getSiteAccess(actors.editorA, "site-b")).toBeNull();
    await expectCode(access.requireSiteAccess(actors.editorA, "site-b"), "not_found");
    await expectCode(content.listCollection(actors.editorA, "site-b", "pages"), "not_found");
    await expectCode(content.getDocument(actors.editorA, "site-b", PAGE), "not_found");
  });

  it("un éditeur du site A ne peut pas écrire sur le site B", async () => {
    const headBefore = repos.b.git("rev-parse", "HEAD");
    const doc = await content.getDocument(actors.editorB, "site-b", PAGE);
    const values = structuredClone(doc.values);
    (values.seo as Record<string, unknown>).title = "Piraté par A";
    await expectCode(content.saveDocument(actors.editorA, "site-b", { path: PAGE, baseSha: doc.sha, values }), "not_found");
    await expectCode(content.createEntry(actors.editorA, "site-b", { entryName: "chambres", locale: "fr", title: "Intrus" }), "not_found");
    await expectCode(content.deleteEntry(actors.editorA, "site-b", { path: "content/chambres/fr/suite-panoramique.md", baseSha: "x" }), "not_found");
    expect(repos.b.git("rev-parse", "HEAD")).toBe(headBefore);
  });

  it("un éditeur du site A ne peut pas gérer les membres (ni du A, ni du B)", async () => {
    await expectCode(members.listMembers(actors.editorA, "site-a"), "forbidden");
    await expectCode(members.inviteMember(actors.editorA, "site-a", { email: "x@y.fr", role: "editor" }), "forbidden");
    await expectCode(members.removeMember(actors.editorA, "site-b", { userId: actors.editorB.id }), "not_found");
  });

  it("actualiser un site (relecture du dépôt) : jamais pour un autre client, jamais pour un lecteur", async () => {
    await expectCode(settings.refreshSite(actors.editorA, "site-b"), "not_found");
    await expectCode(settings.refreshSite(actors.viewerA, "site-a"), "forbidden");
    await expectCode(settings.changeSiteBranch(actors.editorA, "site-a", "main"), "forbidden");
  });

  it("aperçu visuel : pas de jeton pour le site d'un autre client, ni pour une personne sans accès", async () => {
    await expectCode(preview.renewPreviewToken(actors.editorA, "site-b"), "not_found");
    await expectCode(preview.renewPreviewToken(actors.stranger, "site-a"), "not_found");
    // Un jeton signé pour le site A ne s'ouvre pas sur le site B, et inversement.
    const token = (await preview.renewPreviewToken(actors.editorA, "site-a")).prefix.replace("/apercu/", "");
    expect(preview.readPreviewToken(token)?.site).toBe("site-a");
    const forB = preview.signPreviewToken("site-b", actors.editorA.id);
    expect((await preview.previewResponse(new Request(`http://localhost:3000/apercu/${forB}/`), forB)).status).toBe(404);
  });

  it("un lecteur peut lire mais pas écrire", async () => {
    const doc = await content.getDocument(actors.viewerA, "site-a", PAGE);
    expect(doc.canWrite).toBe(false);
    await expectCode(content.saveDocument(actors.viewerA, "site-a", { path: PAGE, baseSha: doc.sha, values: doc.values }), "forbidden");
  });

  it("Markdown enregistré : liens et code dangereux neutralisés, texte refusé s'il ne peut pas être isolé", async () => {
    const path = "content/chambres/fr/chambre-classique.md";
    const doc = await content.getDocument(actors.editorA, "site-a", path);
    const body = "Réservez [ici](&#106;avascript:alert(1)) ou <scr<script>ipt>alert(1)</script> <img src=\"/a.webp\" onerror=\"alert(1)\">.";
    const saved = await content.saveDocument(actors.editorA, "site-a", { path, baseSha: doc.sha, values: { ...doc.values, body } });
    expect(saved.status).toBe("saved");
    const file = repos.a.git("show", "HEAD:" + path);
    expect(file).toContain('Réservez ici ou alert(1) <img src="/a.webp">.');
    expect(file).not.toMatch(/javascript|&#106;|<script|onerror/i);

    const again = await content.getDocument(actors.editorA, "site-a", path);
    const head = repos.a.git("rev-parse", "HEAD");
    await expectCode(
      content.saveDocument(actors.editorA, "site-a", { path, baseSha: again.sha, values: { ...again.values, body: "> [cliquez\n> ici](javascript:alert(1))" } }),
      "invalid",
    );
    expect(repos.a.git("rev-parse", "HEAD")).toBe(head);
  });

  it("une personne sans accès ne voit rien", async () => {
    await expectCode(content.getDocument(actors.stranger, "site-a", PAGE), "not_found");
  });

  it("l'éditeur écrit sur son site, en son nom", async () => {
    const doc = await content.getDocument(actors.editorA, "site-a", PAGE);
    const values = structuredClone(doc.values);
    (values.seo as Record<string, unknown>).title = "Nouveau titre A";
    const result = await content.saveDocument(actors.editorA, "site-a", { path: PAGE, baseSha: doc.sha, values });
    expect(result.status).toBe("saved");
    expect(repos.a.git("log", "-1", "--format=%an <%ae>|%s")).toBe("Éditrice A <editor-a@client-a.fr>|Mise à jour : Pages › Accueil (fr)");
  });

  it("les champs en lecture seule ne sont jamais écrits", async () => {
    const doc = await content.getDocument(actors.editorA, "site-a", PAGE);
    const result = await content.saveDocument(actors.editorA, "site-a", {
      path: PAGE,
      baseSha: doc.sha,
      values: { ...doc.values, page: "Renommée" },
    });
    expect(result.status).toBe("unchanged");
  });

  it("le garde-fou des chemins s'applique à travers les services", async () => {
    for (const path of ["../../etc/passwd", ".git/config", "package.json", "triaina.config.yml", "build.mjs"]) {
      await expect(content.getDocument(actors.editorA, "site-a", path), path).rejects.toBeTruthy();
    }
    // L'agence, elle, peut lire la configuration.
    await expect(content.getDocument(actors.owner, "site-a", "triaina.config.yml")).rejects.toBeTruthy();
  });

  it("détecte les conflits et renvoie la version distante", async () => {
    const mine = await content.getDocument(actors.editorA, "site-a", PAGE);
    const theirs = await content.getDocument(actors.owner, "site-a", PAGE);
    const tv = structuredClone(theirs.values);
    (tv.seo as Record<string, unknown>).description = "Modifié par l'agence";
    expect((await content.saveDocument(actors.owner, "site-a", { path: PAGE, baseSha: theirs.sha, values: tv })).status).toBe("saved");

    const mv = structuredClone(mine.values);
    (mv.seo as Record<string, unknown>).title = "Ma version";
    const result = await content.saveDocument(actors.editorA, "site-a", { path: PAGE, baseSha: mine.sha, values: mv });
    expect(result.status).toBe("conflict");
    if (result.status === "conflict") {
      expect((result.theirs.values.seo as Record<string, unknown>).description).toBe("Modifié par l'agence");
      expect(result.author).toBe("Owner");
    }
  });

  it("refuse des valeurs invalides", async () => {
    const doc = await content.getDocument(actors.editorA, "site-a", "content/reglages.json");
    const values = structuredClone(doc.values);
    (values.coordonnees as Record<string, unknown>).email = "pas-un-email";
    const result = await content.saveDocument(actors.editorA, "site-a", { path: "content/reglages.json", baseSha: doc.sha, values });
    expect(result).toMatchObject({ status: "invalid", errors: { "coordonnees.email": "Adresse e-mail invalide." } });
  });

  it("crée et supprime une entrée de collection", async () => {
    const { path } = await content.createEntry(actors.editorA, "site-a", { entryName: "chambres", locale: "fr", title: "Chambre Famille" });
    expect(path).toBe("content/chambres/fr/chambre-famille.md");
    const doc = await content.getDocument(actors.editorA, "site-a", path);
    expect(doc.values.titre).toBe("Chambre Famille");
    await content.deleteEntry(actors.editorA, "site-a", { path, baseSha: doc.sha! });
    await expectCode(content.getDocument(actors.editorA, "site-a", path), "not_found");
    // Les pages ne peuvent pas être créées (create: false).
    await expectCode(content.createEntry(actors.editorA, "site-a", { entryName: "pages", locale: "fr", title: "X" }), "forbidden");
  });
});

describe("espaces clients : un client connecte ses sites sans voir les autres", () => {
  it("l'agence crée l'espace ; son administrateur ne voit que ses sites et ne touche ni à la GitHub App ni au serveur", async () => {
    const { db } = await import("@/lib/db/client");
    const schema = await import("@/lib/db/schema");
    const { eq } = await import("drizzle-orm");
    const spaces = await import("@/server/services/client-spaces");
    const connect = await import("@/server/services/connect");
    const accounts = await import("@/lib/auth/accounts");

    // Seul le propriétaire de l'agence crée un espace client.
    await expectCode(spaces.createClientSpace(actors.editorA, { name: "Intrus", email: "x@intrus.fr" }), "forbidden");
    const created = await spaces.createClientSpace(actors.owner, { name: "Client C", email: "admin-c@client-c.fr", personName: "Admin C" });
    const [space] = await db.select().from(schema.organization).where(eq(schema.organization.slug, created.slug));
    const [person] = await db.select().from(schema.user).where(eq(schema.user.email, "admin-c@client-c.fr"));
    const adminC: Actor = { id: person!.id, email: person!.email, name: person!.name };
    const roles = await db.select().from(schema.organizationMember).where(eq(schema.organizationMember.organizationId, space!.id));
    expect(roles.map((r) => [r.userId === actors.owner.id ? "agence" : "client", r.role]).sort()).toEqual([["agence", "owner"], ["client", "admin"]]);

    // Compte actif sans site (pour connecter le premier), hors liste de l'agence.
    expect(await accounts.mayOpenSession(db, ["owner@triaina.fr"], "admin-c@client-c.fr")).toBe(true);

    // Ses sites seulement ; les autres clients ne voient pas les siens ; l'agence voit tout.
    const [siteC] = await db
      .insert(schema.site)
      .values({ organizationId: space!.id, slug: "site-c", name: "Site C", storeKind: "local", localPath: repos.a.repo })
      .returning();
    const names = async (a: Actor) => (await access.listAccessibleSites(a)).map((s) => s.site.slug).sort();
    expect(await names(adminC)).toEqual(["site-c"]);
    expect(await names(actors.editorA)).toEqual(["site-a"]);
    expect(await names(actors.owner)).toEqual(["site-a", "site-b", "site-c"]);
    await expectCode(access.requireSiteAccess(adminC, "site-a", "site:read"), "not_found");
    expect((await access.requireSiteAccess(adminC, "site-c", "members:manage")).site.id).toBe(siteC!.id);

    // Assistant de connexion : son espace seulement, pas de création de GitHub App, pas de dépôt sur le serveur.
    const [agency] = await db.select().from(schema.organization).where(eq(schema.organization.slug, "triaina"));
    await db.insert(schema.githubInstallation).values({ id: 424242, organizationId: agency!.id, accountLogin: "agence", accountType: "Organization" });
    const context = await connect.connectionContext(adminC);
    expect(context.organizations.map((o) => o.id)).toEqual([space!.id]);
    expect(context.installations).toEqual([]);
    expect(context.canCreateApp).toBe(false);
    expect(context.localAllowed).toBe(false);
    await expectCode(connect.prepareAppManifest(adminC, { owner: "client-c", kind: "user", name: "App pirate" }), "forbidden");
    await expectCode(connect.validateLocalRepository(adminC, { path: repos.b.repo, branch: "main" }), "forbidden");
    await expectCode(connect.listRepositories(adminC, 424242), "not_found");
    // Retour de GitHub avec l'installation d'un autre espace : refusé (l'identifiant vient de l'adresse).
    const state = await connect.createInstallState(adminC, space!.id);
    await expectCode(connect.completeInstallation(adminC, 424242, state), "forbidden");
    const [still] = await db.select().from(schema.githubInstallation).where(eq(schema.githubInstallation.id, 424242));
    expect(still!.organizationId).toBe(agency!.id);

    // Un client ne gère pas les espaces (création, liens d'activation).
    expect(await spaces.listClientSpaces(adminC)).toBeNull();
    await expectCode(spaces.createClientSpace(adminC, { name: "Autre", email: "y@autre.fr" }), "forbidden");
  });
});
