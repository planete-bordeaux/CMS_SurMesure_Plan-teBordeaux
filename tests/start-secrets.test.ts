import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error script de démarrage en JavaScript, sans déclarations de types
import { resolveSecrets } from "../scripts/lib/secrets.mjs";

const dir = () => mkdtempSync(join(tmpdir(), "triaina-secrets-"));
const strong = (c: string) => c.repeat(40);
type Env = Record<string, string | undefined>;

describe("secrets au démarrage", () => {
  it("en production, n'invente aucun secret ; sans secret de session, le démarrage s'arrête proprement", () => {
    const d = dir();
    const env: Env = {};
    const result = resolveSecrets({ env, dataDir: d, production: true });
    expect(result.missing.join(" ")).toMatch(/BETTER_AUTH_SECRET/);
    expect(existsSync(join(d, ".auth-secret"))).toBe(false);
    expect(existsSync(join(d, ".secret-box-key"))).toBe(false);
  });

  it("en production, reprend un ancien secret de session sur le volume avec un avertissement", () => {
    const d = dir();
    writeFileSync(join(d, ".auth-secret"), strong("a"));
    const env: Env = { SECRET_BOX_KEY: strong("b") };
    const result = resolveSecrets({ env, dataDir: d, production: true });
    expect(env.BETTER_AUTH_SECRET).toBe(strong("a"));
    expect(env.SECRET_BOX_KEY).toBe(strong("b"));
    expect(result.missing).toEqual([]);
    expect(result.warnings.join(" ")).toMatch(/volume/);
  });

  it("SECRET_BOX_KEY absente ou invalide : le CMS démarre quand même (mode dégradé), avec un avertissement clair", () => {
    // Sur Railway (service avec volume), refuser de démarrer = CMS hors ligne : jamais pour cette clé.
    const cases: Array<[Env, RegExp]> = [
      [{ BETTER_AUTH_SECRET: strong("a") }, /absente/],
      [{ BETTER_AUTH_SECRET: strong("a"), SECRET_BOX_KEY: "courte" }, /trop courte/],
      [{ BETTER_AUTH_SECRET: strong("a"), SECRET_BOX_KEY: strong("a") }, /identique/],
    ];
    for (const [env, reason] of cases) {
      const d = dir();
      const result = resolveSecrets({ env, dataDir: d, production: true });
      expect(result.missing).toEqual([]);
      expect(result.warnings.join(" ")).toMatch(reason);
      expect(result.warnings.join(" ")).toMatch(/SECRET_BOX_KEY dans les variables/);
      // Clé invalide écartée (jamais utilisée), et rien n'est généré sur le volume.
      expect(env.SECRET_BOX_KEY).toBeUndefined();
      expect(existsSync(join(d, ".secret-box-key"))).toBe(false);
    }
  });

  it("un secret de session trop court est signalé sans arrêter le CMS", () => {
    const result = resolveSecrets({ env: { BETTER_AUTH_SECRET: "court", SECRET_BOX_KEY: strong("b") }, dataDir: dir(), production: true });
    expect(result.missing).toEqual([]);
    expect(result.warnings.join(" ")).toMatch(/trop court/);
  });

  it("hors production, génère les deux secrets sur le volume (comportement local inchangé)", () => {
    const d = dir();
    const env: Env = {};
    expect(resolveSecrets({ env, dataDir: d, production: false }).missing).toEqual([]);
    expect(env.BETTER_AUTH_SECRET).toBe(readFileSync(join(d, ".auth-secret"), "utf8"));
    expect(env.SECRET_BOX_KEY).toBe(readFileSync(join(d, ".secret-box-key"), "utf8"));
    expect(env.SECRET_BOX_KEY).not.toBe(env.BETTER_AUTH_SECRET);
  });
});
