import { beforeAll, describe, expect, it } from "vitest";
import { createRepo, setupTestEnv } from "./helpers";
import type { Actor } from "@/server/access";
import type * as AccessModule from "@/server/access";
import type * as AccountsModule from "@/lib/auth/accounts";
import type * as AdminModule from "@/lib/auth/admin";
import type * as AuthModule from "@/lib/auth/auth";
import type * as DbModule from "@/lib/db/client";
import type * as MembersModule from "@/server/services/members";
import type * as SchemaModule from "@/lib/db/schema";

/**
 * Comptes clients du CMS verrouillé (AUTH_MODE=password) : invitation par lien d'activation à usage unique, mot de
 * passe choisi par la personne, accès limité à ses sites, déconnexion quand on lui retire son dernier site.
 */

process.env.AUTH_MODE = "password";
process.env.ADMIN_EMAIL = "proprietaire.test@triaina.fr";

const ADMIN = "proprietaire.test@triaina.fr";
// Valeurs de test, propres à ce fichier : jamais de vrais mots de passe.
const ADMIN_PASSWORD = "Phrase du proprietaire de test 2026";
const CLARA = "clara.test@client-exemple.fr";
const CLARA_PASSWORD = "Une phrase de passe de test pour Clara 77";

let auth: typeof AuthModule.auth;
let db: typeof DbModule.db;
let schema: typeof SchemaModule;
let accounts: typeof AccountsModule;
let admin: typeof AdminModule;
let access: typeof AccessModule;
let members: typeof MembersModule;
let owner: Actor;
let otherOrgOwner: Actor;

const signIn = (email: string, password: string) =>
  auth.handler(
    new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000", "x-real-ip": "203.0.113.20" },
      body: JSON.stringify({ email, password }),
    }),
  );

const tokenOf = (url: string | null) => (url ?? "").split("/invitation/")[1] ?? "";
const actorOf = async (email: string): Promise<Actor> => {
  const [row] = await db.select().from(schema.user).where((await import("drizzle-orm")).eq(schema.user.email, email));
  return { id: row!.id, email: row!.email, name: row!.name };
};

beforeAll(async () => {
  const { dir } = await setupTestEnv();
  ({ auth } = await import("@/lib/auth/auth"));
  ({ db } = await import("@/lib/db/client"));
  schema = await import("@/lib/db/schema");
  accounts = await import("@/lib/auth/accounts");
  admin = await import("@/lib/auth/admin");
  access = await import("@/server/access");
  members = await import("@/server/services/members");

  const { userId } = await admin.ensureAdmin(db as never, { email: ADMIN, name: "Propriétaire", password: ADMIN_PASSWORD });
  owner = { id: userId, email: ADMIN, name: "Propriétaire" };
  const [org] = await db.select().from(schema.organization);
  const repoA = createRepo(dir, "site-a");
  const repoB = createRepo(dir, "site-b");
  const repoC = createRepo(dir, "site-c");
  await db.insert(schema.site).values([
    { organizationId: org!.id, slug: "site-a", name: "Site A", storeKind: "local", localPath: repoA.repo },
    { organizationId: org!.id, slug: "site-b", name: "Site B", storeKind: "local", localPath: repoB.repo },
  ]);
  // Une autre organisation (autre agence) et son propriétaire.
  const [other] = await db.insert(schema.organization).values({ name: "Autre agence", slug: "autre" }).returning();
  const otherId = crypto.randomUUID();
  await db.insert(schema.user).values({ id: otherId, email: "autre.agence@exemple.fr", name: "Autre", emailVerified: true });
  await db.insert(schema.organizationMember).values({ organizationId: other!.id, userId: otherId, role: "owner" });
  await db.insert(schema.site).values({ organizationId: other!.id, slug: "site-c", name: "Site C", storeKind: "local", localPath: repoC.repo });
  otherOrgOwner = { id: otherId, email: "autre.agence@exemple.fr", name: "Autre" };
});

describe("comptes clients (CMS verrouillé)", () => {
  let firstToken = "";

  it("inviter crée un lien d'activation, le compte reste en attente et ne peut pas se connecter", async () => {
    const { inviteUrl } = await members.inviteMember(owner, "site-a", { email: CLARA, name: "Clara", role: "editor" });
    expect(inviteUrl).toMatch(/^http:\/\/localhost:3000\/invitation\/[A-Za-z0-9_-]{43}$/);
    firstToken = tokenOf(inviteUrl);
    // Seule l'empreinte du jeton est en base.
    const tokens = await db.select().from(schema.verification);
    expect(tokens.some((t) => t.identifier.includes(firstToken))).toBe(false);
    expect((await accounts.readInvitation(db, firstToken))?.email).toBe(CLARA);
    const list = await members.listMembers(owner, "site-a");
    expect(list.members.find((m) => m.email === CLARA)?.pending).toBe(true);
    expect((await signIn(CLARA, CLARA_PASSWORD)).status).toBe(401);
  });

  it("refuse un mot de passe faible, puis active le compte ; le lien ne sert qu'une fois", async () => {
    await expect(accounts.acceptInvitation(db, firstToken, { password: "court" })).rejects.toBeInstanceOf(accounts.InvitationError);
    const done = await accounts.acceptInvitation(db, firstToken, { name: "Clara T.", password: CLARA_PASSWORD });
    expect(done.email).toBe(CLARA);
    expect(await accounts.readInvitation(db, firstToken)).toBeNull();
    await expect(accounts.acceptInvitation(db, firstToken, { password: "Une autre phrase de passe 2026" })).rejects.toBeInstanceOf(accounts.InvitationError);
    const list = await members.listMembers(owner, "site-a");
    expect(list.members.find((m) => m.email === CLARA)).toMatchObject({ pending: false, name: "Clara T." });
  });

  it("la personne activée se connecte et ne voit que son site", async () => {
    const response = await signIn(CLARA, CLARA_PASSWORD);
    expect(response.status).toBe(200);
    // Même règle à chaque requête (server/session.ts) : la session ouverte est reconnue.
    expect(await accounts.mayOpenSession(db, [ADMIN], CLARA)).toBe(true);
    expect(await accounts.mayOpenSession(db, [ADMIN], "sans.compte@exemple.fr")).toBe(false);
    expect(response.headers.get("set-cookie") ?? "").toContain("triaina.session_token=");
    const clara = await actorOf(CLARA);
    expect((await access.listAccessibleSites(clara)).map((s) => s.site.slug)).toEqual(["site-a"]);
    await expect(access.requireSiteAccess(clara, "site-b")).rejects.toMatchObject({ code: "not_found" });
    // Éditrice : ni inviter, ni créer de lien pour quelqu'un d'autre.
    await expect(members.inviteMember(clara, "site-a", { email: "x@exemple.fr", role: "editor" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(members.memberLink(clara, "site-a", { userId: owner.id })).rejects.toMatchObject({ code: "forbidden" });
  });

  it("une adresse sans aucun site (et hors liste de l'agence) n'ouvre pas de session", async () => {
    await admin.ensureAdmin(db as never, { email: "sans.site@exemple.fr", name: "Sans site", password: "Une phrase sans aucun site 2026" });
    // ensureAdmin la rend propriétaire de l'agence : seule la liste ADMIN_EMAIL / AUTH_ALLOWED_EMAILS compte pour l'agence.
    expect((await signIn("sans.site@exemple.fr", "Une phrase sans aucun site 2026")).status).toBe(401);
  });

  it("une personne déjà activée ajoutée à un autre site n'a pas besoin de lien", async () => {
    const { inviteUrl } = await members.inviteMember(owner, "site-b", { email: CLARA, role: "viewer" });
    expect(inviteUrl).toBeNull();
    const clara = await actorOf(CLARA);
    expect((await access.listAccessibleSites(clara)).map((s) => s.site.slug).sort()).toEqual(["site-a", "site-b"]);
  });

  it("un nouveau lien remplace les précédents ; un lien expiré ne sert plus", async () => {
    const clara = await actorOf(CLARA);
    const first = tokenOf((await members.memberLink(owner, "site-a", { userId: clara.id })).inviteUrl);
    const second = tokenOf((await members.memberLink(owner, "site-a", { userId: clara.id })).inviteUrl);
    expect(await accounts.readInvitation(db, first)).toBeNull();
    expect((await accounts.readInvitation(db, second))?.email).toBe(CLARA);
    const old = await accounts.createInvitation(db, clara.id, Date.now() - accounts.INVITE_TTL_MS - 1000);
    expect(await accounts.readInvitation(db, old)).toBeNull();
    // Jeton mal formé : refusé sans requête.
    expect(await accounts.readInvitation(db, "../../etc")).toBeNull();
  });

  it("mot de passe choisi à l'invitation : compte activé tout de suite, sans lien, accès à ce site seulement", async () => {
    const email = "choisi.test@client-exemple.fr";
    // Mot de passe trop faible : refusé avant toute écriture (aucun compte créé).
    await expect(members.inviteMember(owner, "site-a", { email, role: "editor", password: "court" })).rejects.toMatchObject({ code: "invalid" });
    expect((await db.select().from(schema.user)).some((u) => u.email === email)).toBe(false);
    const result = await members.inviteMember(owner, "site-a", { email, name: "Choisi", role: "editor", password: "Une phrase choisie par l'agence 2026" });
    expect(result).toMatchObject({ inviteUrl: null, passwordSet: true });
    expect((await signIn(email, "Une phrase choisie par l'agence 2026")).status).toBe(200);
    const person = await actorOf(email);
    expect((await access.listAccessibleSites(person)).map((s) => s.site.slug)).toEqual(["site-a"]);
    expect((await members.listMembers(owner, "site-a")).members.find((m) => m.email === email)?.pending).toBe(false);
    // Une personne qui a déjà son mot de passe : on ne le remplace pas à l'invitation.
    await expect(members.inviteMember(owner, "site-b", { email, role: "viewer", password: "Une autre phrase de l'agence 2026" })).rejects.toMatchObject({ code: "invalid" });
    await members.removeMember(owner, "site-a", { userId: person.id });
  });

  it("le démarrage garde les sessions et les liens des comptes clients, ferme les autres", async () => {
    const clara = await actorOf(CLARA);
    const stranger = await actorOf("sans.site@exemple.fr");
    await db.insert(schema.session).values([
      { id: crypto.randomUUID(), token: "t-clara", userId: clara.id, expiresAt: new Date(Date.now() + 3600_000) },
      { id: crypto.randomUUID(), token: "t-stranger", userId: stranger.id, expiresAt: new Date(Date.now() + 3600_000) },
    ]);
    const pending = tokenOf((await members.inviteMember(owner, "site-a", { email: "en.attente@client-exemple.fr", role: "viewer" })).inviteUrl);
    await db.insert(schema.verification).values({ id: crypto.randomUUID(), identifier: "lien-magique", value: "x", expiresAt: new Date(Date.now() + 3600_000) });
    const result = await admin.lockDown(db as never, [ADMIN]);
    expect(result.tokensRemoved).toBe(1);
    const tokens = (await db.select().from(schema.session)).map((s) => s.token);
    expect(tokens).toContain("t-clara");
    expect(tokens).not.toContain("t-stranger");
    expect((await accounts.readInvitation(db, pending))?.email).toBe("en.attente@client-exemple.fr");
  });

  it("pas de lien pour une personne qui a aussi accès aux sites d'une autre organisation", async () => {
    const clara = await actorOf(CLARA);
    const [siteC] = await db.select().from(schema.site).where((await import("drizzle-orm")).eq(schema.site.slug, "site-c"));
    await db.insert(schema.siteMember).values({ siteId: siteC!.id, userId: clara.id, role: "editor" });
    await expect(members.memberLink(owner, "site-a", { userId: clara.id })).rejects.toMatchObject({ code: "forbidden" });
    await expect(members.memberLink(otherOrgOwner, "site-c", { userId: clara.id })).rejects.toMatchObject({ code: "forbidden" });
    await members.removeMember(otherOrgOwner, "site-c", { userId: clara.id });
  });

  it("retirer le dernier site déconnecte la personne et l'empêche de se reconnecter", async () => {
    const clara = await actorOf(CLARA);
    await members.removeMember(owner, "site-b", { userId: clara.id });
    // Encore un site : la session reste ouverte.
    expect((await db.select().from(schema.session)).some((s) => s.token === "t-clara")).toBe(true);
    await members.removeMember(owner, "site-a", { userId: clara.id });
    expect((await db.select().from(schema.session)).some((s) => s.userId === clara.id)).toBe(false);
    expect(await accounts.mayOpenSession(db, [ADMIN], CLARA)).toBe(false);
    expect((await signIn(CLARA, CLARA_PASSWORD)).status).toBe(401);
    // Le propriétaire, lui, se connecte toujours.
    expect((await signIn(ADMIN, ADMIN_PASSWORD)).status).toBe(200);
  });
});
