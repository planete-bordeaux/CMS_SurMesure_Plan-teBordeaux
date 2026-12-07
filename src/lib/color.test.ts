import { describe, expect, it } from "vitest";
import { accentTokens, contrastRatio, normalizeHex } from "./color";

const LIGHT_BG = "#ffffff";
const DARK_BG = "#1d1417";

function parseLightDark(value: string) {
  const match = value.match(/light-dark\((#[0-9a-f]{6}), (#[0-9a-f]{6})\)/);
  if (!match) throw new Error(value);
  return { light: match[1]!, dark: match[2]! };
}

describe("couleurs d'accent (marque blanche)", () => {
  it("normalise les couleurs hexadécimales", () => {
    expect(normalizeHex("#ABC")).toBe("#aabbcc");
    expect(normalizeHex(" #2563EB ")).toBe("#2563eb");
    expect(normalizeHex("bleu")).toBeNull();
  });

  it("calcule le contraste WCAG", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(contrastRatio("#2563eb", "#ffffff")).toBeGreaterThan(4.5);
  });

  it.each(["#bf1818", "#6d1924", "#b22e36", "#da5b57", "#d5ad07", "#020203", "#2563eb", "#0f766e", "#c2410c", "#7c3aed", "#eab308", "#18181b", "#ffffff", "#ffe600", "#7fdbff"])(
    "garantit le contraste AA pour %s",
    (accent) => {
      const tokens = accentTokens(accent);
      expect(contrastRatio(tokens["--brand"], tokens["--brand-foreground"])).toBeGreaterThanOrEqual(4.5);
      const text = parseLightDark(tokens["--brand-text"]);
      expect(contrastRatio(text.light, LIGHT_BG)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(text.dark, DARK_BG)).toBeGreaterThanOrEqual(4.5);
      // Sur le fond « accent doux » sombre (accent à ~18 % sur la surface).
      const soft = (hex: string) => {
        const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
        const d = [0x1d, 0x14, 0x17];
        return `#${c.map((v, i) => Math.round(v * 0.2 + d[i]! * 0.8).toString(16).padStart(2, "0")).join("")}`;
      };
      expect(contrastRatio(text.dark, soft(tokens["--brand"]))).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("garde le rouge Bordeaux (accent par défaut) et le bleu Triaina intacts sur les boutons", () => {
    expect(accentTokens("#BF1818")["--brand"]).toBe("#bf1818");
    expect(accentTokens(null)["--brand"]).toBe("#bf1818");
    expect(accentTokens("#2563EB")["--brand"]).toBe("#2563eb");
  });
});
