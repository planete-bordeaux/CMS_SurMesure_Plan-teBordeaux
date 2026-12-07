import { beforeAll, describe, expect, it } from "vitest";
import { setupTestEnv } from "./helpers";
import type * as AuthModule from "@/lib/auth/auth";
import type * as DemoModule from "@/lib/auth/demo";

/**
 * Accès démo de la version locale : réservé aux comptes de démonstration,
 * jamais exposé par une URL, et impossible sur un CMS en ligne.
 */

let auth: typeof AuthModule.auth;
let demo: typeof DemoModule;

beforeAll(async () => {
  await setupTestEnv();
  ({ auth } = await import("@/lib/auth/auth"));
  demo = await import("@/lib/auth/demo");
  const { db } = await import("@/lib/db/client");
  const schema = await import("@/lib/db/schema");
  await db.insert(schema.user).values([
    { id: crypto.randomUUID(), email: "claire@hotel-demo.fr", name: "Claire Martin", emailVerified: true },
    { id: crypto.randomUUID(), email: "cliente@vraie-entreprise.fr", name: "Vraie cliente", emailVerified: true },
  ]);
});

describe("accès démo (version locale)", () => {
  it("ouvre une session pour un compte de démonstration", async () => {
    const result = await auth.api.demoSignIn({ body: { email: "claire@hotel-demo.fr" }, headers: new Headers(), returnHeaders: true });
    expect(result.headers.get("set-cookie")).toContain("triaina.session_token=");
  });

  it("refuse tout autre compte, même existant", async () => {
    await expect(auth.api.demoSignIn({ body: { email: "cliente@vraie-entreprise.fr" }, headers: new Headers() })).rejects.toThrow();
  });

  it("n'est exposé par aucune URL", async () => {
    for (const path of ["/api/auth/demo-sign-in", "/api/auth/demo-login", "/api/auth/demoSignIn"]) {
      const response = await auth.handler(
        new Request(`http://localhost:3000${path}`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: "http://localhost:3000" },
          body: JSON.stringify({ email: "claire@hotel-demo.fr" }),
        }),
      );
      expect(response.status, path).toBe(404);
      expect(response.headers.get("set-cookie") ?? "").not.toContain("session_token");
    }
  });

  it("ne liste que les comptes de démonstration présents dans la base", async () => {
    const accounts = await demo.listDemoAccounts();
    expect(accounts.map((a) => a.email)).toEqual(["claire@hotel-demo.fr"]);
    expect(accounts[0]).toMatchObject({ name: "Claire Martin", description: "Éditrice de l'Hôtel Démo" });
  });

  it("en ligne, seulement en pré-production protégée par mot de passe", () => {
    expect(demo.demoLoginAllowed("https://cms.triaina.fr", true, "true", "mot-de-passe")).toBe(true);
    expect(demo.demoLoginAllowed("https://cms.triaina.fr", true, undefined, "mot-de-passe")).toBe(false);
    expect(demo.demoLoginAllowed("https://cms.triaina.fr", true, "true", "  ")).toBe(false);
  });

  it("n'existe jamais sur un CMS en ligne sans pré-production, même activé par erreur", () => {
    expect(demo.demoLoginAllowed("https://cms.triaina.fr", true, "true")).toBe(false);
    expect(demo.demoLoginAllowed("http://192.168.1.20:3000", false, "true")).toBe(false);
    expect(demo.demoLoginAllowed("http://localhost:3000", true, undefined)).toBe(false);
    expect(demo.demoLoginAllowed("http://localhost:3000", true, "true")).toBe(true);
    expect(demo.demoLoginAllowed("http://localhost:3000", false, undefined)).toBe(true);
  });

  it("n'accepte que des requêtes arrivées par localhost", () => {
    expect(demo.isLocalHost("localhost:3000")).toBe(true);
    expect(demo.isLocalHost("127.0.0.1:3000")).toBe(true);
    expect(demo.isLocalHost("192.168.1.20:3000")).toBe(false);
    expect(demo.isLocalHost("cms.triaina.fr")).toBe(false);
    expect(demo.isLocalHost("localhost.evil.fr")).toBe(false);
    expect(demo.isLocalHost(null)).toBe(false);
  });
});
