import { beforeAll, describe, expect, it } from "vitest";
import { setupTestEnv } from "./helpers";
import type * as AuthModule from "@/lib/auth/auth";
import type * as AdminModule from "@/lib/auth/admin";
import type * as DbModule from "@/lib/db/client";
import type * as SchemaModule from "@/lib/db/schema";

/**
 * CMS verrouillé (AUTH_MODE=password) : un seul compte, mot de passe obligatoire, aucun lien par e-mail,
 * blocage après échecs, liste des adresses autorisées.
 */

process.env.AUTH_MODE = "password";
process.env.ADMIN_EMAIL = "lucas.test@triaina.fr";
process.env.AUTH_MAX_FAILURES = "3";
process.env.AUTH_BACKOFF_FROM = "4";
process.env.AUTH_BACKOFF_BASE_MS = "5";

const ADMIN = "lucas.test@triaina.fr";
// Valeur de test, propre à ce fichier : jamais un vrai mot de passe.
const PASSWORD = "Phrase de test, longue et jetable 2026";

let auth: typeof AuthModule.auth;
let deviceCookie = "";
let db: typeof DbModule.db;
let schema: typeof SchemaModule;
let admin: typeof AdminModule;

const signIn = (email: string, password: string, ip = "203.0.113.7", cookie?: string) =>
  auth.handler(
    new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000", "x-real-ip": ip, ...(cookie ? { cookie } : {}) },
      body: JSON.stringify({ email, password }),
    }),
  );

beforeAll(async () => {
  await setupTestEnv();
  ({ auth } = await import("@/lib/auth/auth"));
  ({ db } = await import("@/lib/db/client"));
  schema = await import("@/lib/db/schema");
  admin = await import("@/lib/auth/admin");
  await admin.ensureAdmin(db as never, { email: ADMIN, name: "Lucas Lecoq", password: PASSWORD });
});

describe("connexion par mot de passe (CMS verrouillé)", () => {
  it("le bon mot de passe ouvre une session (cookie httpOnly)", async () => {
    const response = await signIn(ADMIN, PASSWORD);
    expect(response.status).toBe(200);
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toContain("triaina.session_token=");
    expect(cookie.toLowerCase()).toContain("httponly");
    // Appareil connu (cookie signé lié à l'e-mail), limité aux routes d'authentification.
    expect(cookie).toMatch(/triaina\.device=[^;]+;[^,]*Path=\/api\/auth/);
    deviceCookie = (cookie.match(/triaina\.device=[^;]+/) ?? [""])[0];
  });

  it("un mauvais mot de passe ou une adresse inconnue donnent la même réponse", async () => {
    const wrong = await signIn(ADMIN, "mauvais mot de passe");
    const unknown = await signIn("inconnu@exemple.fr", PASSWORD);
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await wrong.json()).toEqual(await unknown.json());
  });

  it("une adresse hors liste autorisée n'ouvre jamais de session, même avec un mot de passe valide en base", async () => {
    await admin.ensureAdmin(db as never, { email: "autre@exemple.fr", name: "Autre", password: "Un autre mot de passe de test 99" });
    const response = await signIn("autre@exemple.fr", "Un autre mot de passe de test 99");
    expect(response.status).toBe(401);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("bloque l'IP qui échoue trop, sans empêcher le propriétaire de se connecter depuis ailleurs", async () => {
    for (let i = 0; i < 3; i++) await signIn(ADMIN, `faux ${i}`, "198.51.100.9");
    const blocked = await signIn(ADMIN, PASSWORD, "198.51.100.9");
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("set-cookie")).toBeNull();
    // Une autre adresse (le propriétaire, chez lui) passe avec le bon mot de passe.
    const owner = await signIn(ADMIN, PASSWORD, "192.0.2.55");
    expect(owner.status).toBe(200);
  });

  it("une attaque répartie sur beaucoup d'IP ne bloque pas le propriétaire : appareil connu sans délai, nouvel appareil ralenti mais accepté", async () => {
    for (let i = 0; i < 12; i++) expect((await signIn(ADMIN, `faux ${i}`, `203.0.113.${100 + i}`)).status).not.toBe(200);
    // Appareil connu : connexion immédiate au bon mot de passe.
    const known = await signIn(ADMIN, PASSWORD, "192.0.2.80", deviceCookie);
    expect(known.status).toBe(200);
    // Nouvel appareil : ralenti (file d'attente), mais jamais refusé d'office.
    const fresh = await signIn(ADMIN, PASSWORD, "192.0.2.81");
    expect(fresh.status).toBe(200);
    // Le pic est journalisé.
    const rows = await db.select().from(schema.auditLog);
    expect(rows.some((r) => r.action === "auth.attack" && r.target === ADMIN)).toBe(true);
  });

  it("le ralentissement double tous les 5 échecs, plafonné", async () => {
    const { backoffDelay } = await import("@/lib/auth/auth");
    expect(backoffDelay(3, 1000, 10)).toBe(0);
    expect(backoffDelay(10, 1000, 10)).toBe(1000);
    expect(backoffDelay(15, 1000, 10)).toBe(2000);
    expect(backoffDelay(500, 1000, 10)).toBe(15000);
  });

  it("une adresse e-mail démesurée est tronquée avant d'être journalisée", async () => {
    await signIn("a".repeat(5000) + "@exemple.fr", "x", "203.0.113.250");
    const rows = await db.select().from(schema.auditLog);
    expect(Math.max(...rows.map((r) => (r.target ?? "").length))).toBeLessThanOrEqual(254);
  });

  it("un redéploiement avec le même mot de passe ne ferme pas la session ; un nouveau mot de passe, si", async () => {
    const [row] = (await db.select().from(schema.user)).filter((u) => u.email === ADMIN);
    await db.insert(schema.session).values({ id: crypto.randomUUID(), token: "t-admin", userId: row!.id, expiresAt: new Date(Date.now() + 3600_000) });
    const same = await admin.ensureAdmin(db as never, { email: ADMIN, name: "Lucas Lecoq", password: PASSWORD });
    expect(same.passwordSet).toBe(false);
    expect((await db.select().from(schema.session)).some((x) => x.token === "t-admin")).toBe(true);
    const changed = await admin.ensureAdmin(db as never, { email: ADMIN, name: "Lucas Lecoq", password: "Un nouveau mot de passe de test 2027" });
    expect(changed.passwordSet).toBe(true);
    expect((await db.select().from(schema.session)).some((x) => x.token === "t-admin")).toBe(false);
    // On remet le mot de passe d'origine pour la suite des tests.
    await admin.ensureAdmin(db as never, { email: ADMIN, name: "Lucas Lecoq", password: PASSWORD });
  });

  it("aucune connexion par lien ni accès démo n'existe", async () => {
    const link = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/magic-link", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: ADMIN }),
      }),
    );
    expect(link.status).toBe(404);
    expect((auth.api as Record<string, unknown>).signInMagicLink).toBeUndefined();
    expect((auth.api as Record<string, unknown>).demoSignIn).toBeUndefined();
  });

  it("personne ne peut créer un compte depuis l'extérieur", async () => {
    const response = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "pirate@exemple.fr", password: "Un mot de passe de pirate 2026", name: "Pirate" }),
      }),
    );
    expect(response.status).toBeGreaterThanOrEqual(400);
    const found = await db.select().from(schema.user);
    expect(found.some((u) => u.email === "pirate@exemple.fr")).toBe(false);
  });

  it("le démarrage ferme les sessions des autres adresses et supprime les jetons de lien", async () => {
    const other = (await db.select().from(schema.user)).find((u) => u.email === "autre@exemple.fr")!;
    await db.insert(schema.session).values({ id: crypto.randomUUID(), token: "t-autre", userId: other.id, expiresAt: new Date(Date.now() + 3600_000) });
    await db.insert(schema.verification).values({ id: crypto.randomUUID(), identifier: "x", value: "y", expiresAt: new Date(Date.now() + 3600_000) });
    const result = await admin.lockDown(db as never, [ADMIN]);
    expect(result.sessionsClosed).toBeGreaterThanOrEqual(1);
    expect(result.tokensRemoved).toBe(1);
  });
});
