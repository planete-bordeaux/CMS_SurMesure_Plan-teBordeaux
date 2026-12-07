import { describe, expect, it } from "vitest";
import { fillLabel } from "./text";

describe("fillLabel", () => {
  it("raccourcit les valeurs longues et retire les balises", () => {
    const long = `<p>${"Village de Megève ".repeat(20)}</p>`;
    const out = fillLabel("Texte riche · {texte}", { texte: long });
    expect(out.length).toBeLessThan(70);
    expect(out.endsWith("…")).toBe(true);
    expect(out).not.toContain("<");
  });
  it("laisse un libellé sans accolades intact et retire un champ vide", () => {
    expect(fillLabel("Bandeau", {})).toBe("Bandeau");
    expect(fillLabel("Titre · {titre}", { titre: "" })).toBe("Titre");
  });
});
