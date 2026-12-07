import { beforeAll, describe, expect, it, vi } from "vitest";
import { setupTestEnv } from "./helpers";
import type * as CredentialsModule from "@/lib/github/credentials";
import type * as DbModule from "@/lib/db/client";
import type * as SchemaModule from "@/lib/db/schema";
import type * as EnvModule from "@/lib/env";
import { sealV1ForTests } from "@/lib/security/secret-box";

/** Identifiants de la GitHub App : un ancien secret (clé dérivée du secret des sessions) est relu puis re-scellé avec la clé dédiée. */

let credentials: typeof CredentialsModule;
let db: typeof DbModule.db;
let schema: typeof SchemaModule;
let env: typeof EnvModule.env;

beforeAll(async () => {
  await setupTestEnv();
  credentials = await import("@/lib/github/credentials");
  ({ db } = await import("@/lib/db/client"));
  schema = await import("@/lib/db/schema");
  ({ env } = await import("@/lib/env"));
});

describe("identifiants GitHub chiffrés", () => {
  it("migre l'ancien format v1 vers v2 à la première lecture", async () => {
    const plain = JSON.stringify({ appId: "123", slug: "triaina-test", privateKey: "cle-de-test", owner: "TriainaFR" });
    await db.insert(schema.appSecret).values({ key: "github_app", value: await sealV1ForTests(plain, env.authSecret) });
    const read = await credentials.githubCredentials();
    expect(read).toMatchObject({ appId: "123", slug: "triaina-test" });
    const [row] = await db.select().from(schema.appSecret);
    expect(row!.value.startsWith("v2.")).toBe(true);
    expect(row!.value).not.toContain("cle-de-test");
  });

  it("sans SECRET_BOX_KEY (mode dégradé) : anciens identifiants lisibles, rien de re-scellé, aucun nouvel enregistrement", async () => {
    const key = env.secretBoxKey;
    const plain = JSON.stringify({ appId: "456", slug: "triaina-degrade", privateKey: "cle-de-test", owner: "TriainaFR" });
    const v1 = await sealV1ForTests(plain, env.authSecret);
    await db.delete(schema.appSecret);
    await db.insert(schema.appSecret).values({ key: "github_app", value: v1 });
    env.secretBoxKey = null;
    // Le cache des identifiants dure 30 s : on se place une minute plus tard pour relire la base.
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000);
    try {
      expect(credentials.canStoreSecrets()).toBe(false);
      expect(await credentials.githubCredentials()).toMatchObject({ appId: "456", slug: "triaina-degrade" });
      await expect(credentials.saveGithubCredentials({ appId: "789", slug: null, privateKey: "x" })).rejects.toThrow(/SECRET_BOX_KEY/);
      const [row] = await db.select().from(schema.appSecret);
      expect(row!.value).toBe(v1);
    } finally {
      clock.mockRestore();
      env.secretBoxKey = key;
    }
  });

  it("n'utilise pas le secret des sessions comme clé de chiffrement", () => {
    expect(env.secretBoxKey).toBeTruthy();
    expect(env.secretBoxKey).not.toBe(env.authSecret);
  });
});
