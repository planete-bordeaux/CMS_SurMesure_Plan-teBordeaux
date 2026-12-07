import { describe, expect, it } from "vitest";
import { open, openAny, seal, sealV1ForTests } from "./secret-box";

describe("coffre à secrets", () => {
  it("chiffre et déchiffre (v2), avec un résultat différent à chaque fois", async () => {
    const a = await seal("contenu-secret-de-test\nabc", "cle-dediee");
    const b = await seal("contenu-secret-de-test\nabc", "cle-dediee");
    expect(a).not.toBe(b);
    expect(a.startsWith("v2.")).toBe(true);
    expect(a).not.toContain("contenu-secret");
    expect(await open(a, "cle-dediee")).toBe("contenu-secret-de-test\nabc");
  });

  it("refuse une autre clé, et la clé des sessions ne suffit pas à lire un secret v2", async () => {
    const sealed = await seal("x", "cle-dediee");
    await expect(open(sealed, "autre-cle")).rejects.toBeTruthy();
    await expect(openAny(sealed, { key: "autre-cle", legacyKey: "cle-dediee" })).rejects.toBeTruthy();
  });

  it("lit l'ancien format v1 (clé des sessions) et signale qu'il faut le re-sceller", async () => {
    const old = await sealV1ForTests("ancien secret", "secret-des-sessions");
    expect(await openAny(old, { key: "cle-dediee", legacyKey: "secret-des-sessions" })).toEqual({ plain: "ancien secret", legacy: true });
    await expect(openAny(old, { key: "cle-dediee" })).rejects.toBeTruthy();
  });

  it("rotation de SECRET_BOX_KEY : lisible avec la clé précédente, à re-sceller ; sans elle, illisible", async () => {
    const sealed = await seal("identifiants", "ancienne-cle-dediee-0123456789abcdef");
    expect(await openAny(sealed, { key: "nouvelle-cle-dediee-0123456789abcdef", previousKey: "ancienne-cle-dediee-0123456789abcdef" })).toEqual({ plain: "identifiants", legacy: true });
    expect(await openAny(sealed, { key: "ancienne-cle-dediee-0123456789abcdef", previousKey: "autre" })).toEqual({ plain: "identifiants", legacy: false });
    await expect(openAny(sealed, { key: "nouvelle-cle-dediee-0123456789abcdef" })).rejects.toBeTruthy();
  });

  it("refuse de sceller sans clé", async () => {
    await expect(seal("x", "")).rejects.toThrow(/manquante/);
  });
});
