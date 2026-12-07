/**
 * Couleurs d'accent en marque blanche.
 *
 * Chaque site choisit sa couleur. On en dérive des variables CSS qui
 * respectent le contraste WCAG AA (4,5:1 pour le texte) :
 * - --brand : fond des boutons principaux (assombri si le blanc ne passe pas) ;
 * - --brand-foreground : texte posé sur --brand ;
 * - --brand-text : couleur de l'accent utilisée comme texte (liens), en clair et en sombre.
 */

export const DEFAULT_ACCENT = "#bf1818";

/** Fonds de référence (doivent rester alignés avec tokens.css). */
const LIGHT_BACKGROUNDS = ["#ffffff", "#faf8f5", "#f4efea"];
const DARK_BACKGROUNDS = ["#1d1417", "#150e10", "#261b1f"];
const INK = "#1c1316";

export const HEX_COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

type Rgb = [number, number, number];
type Oklch = { l: number; c: number; h: number };

export function normalizeHex(input: string): string | null {
  const value = input.trim().toLowerCase();
  if (!HEX_COLOR.test(value)) return null;
  if (value.length === 4) {
    const [, r, g, b] = value;
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return value;
}

function hexToRgb(hex: string): Rgb {
  const value = normalizeHex(hex);
  if (!value) throw new Error(`Couleur invalide : ${hex}`);
  return [0, 2, 4].map((i) => parseInt(value.slice(1 + i, 3 + i), 16) / 255) as Rgb;
}

function rgbToHex([r, g, b]: Rgb): string {
  const to = (v: number) =>
    Math.round(Math.min(1, Math.max(0, v)) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`;
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLinear = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

/** Luminance relative WCAG 2.x. */
export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(toLinear) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Ratio de contraste WCAG entre deux couleurs (1 à 21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

// Conversion sRGB ↔ OKLCH (Björn Ottosson), pour ajuster la luminosité sans dériver la teinte.
function rgbToOklch(rgb: Rgb): Oklch {
  const [r, g, b] = rgb.map(toLinear) as Rgb;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: L, c: Math.hypot(A, B), h: Math.atan2(B, A) };
}

function oklchToRgb({ l: L, c, h }: Oklch): Rgb {
  const A = c * Math.cos(h);
  const B = c * Math.sin(h);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/** Mélange simple de deux couleurs (proportion `t` de `a`), pour estimer les fonds « accent doux ». */
function mix(a: string, b: string, t: number): string {
  const [ra, ga, ba] = hexToRgb(a);
  const [rb, gb, bb] = hexToRgb(b);
  return rgbToHex([ra * t + rb * (1 - t), ga * t + gb * (1 - t), ba * t + bb * (1 - t)]);
}

/** Modifie la luminosité OKLCH jusqu'à atteindre le contraste voulu contre tous les fonds. */
function ensureContrast(hex: string, backgrounds: string[], target: number, direction: -1 | 1): string {
  const base = rgbToOklch(hexToRgb(hex));
  let candidate = hex;
  for (let step = 0; step <= 100; step++) {
    const l = Math.min(1, Math.max(0, base.l + direction * step * 0.01));
    // On réduit un peu la chroma aux extrêmes pour rester dans le gamut sRGB.
    const c = base.c * (1 - Math.abs(l - base.l) * 0.6);
    candidate = rgbToHex(oklchToRgb({ l, c, h: base.h }));
    if (backgrounds.every((bg) => contrastRatio(candidate, bg) >= target)) return candidate;
  }
  return direction === -1 ? INK : "#ffffff";
}

export type AccentTokens = {
  "--brand": string;
  "--brand-foreground": string;
  "--brand-text": string;
};

/** Variables CSS d'accent pour une couleur de marque, contraste AA garanti. */
export function accentTokens(input: string | null | undefined): AccentTokens {
  const hex = normalizeHex(input ?? "") ?? DEFAULT_ACCENT;

  // Texte sur l'accent : blanc de préférence (plus premium), encre si l'accent est clair.
  let fill = hex;
  let foreground = "#ffffff";
  if (contrastRatio("#ffffff", hex) < 4.5) {
    if (contrastRatio(INK, hex) >= 4.5) foreground = INK;
    else fill = ensureContrast(hex, ["#ffffff"], 4.5, -1);
  }

  // Le texte d'accent doit aussi rester lisible sur les fonds « accent doux » (badges, sélections).
  const textLight = ensureContrast(hex, [...LIGHT_BACKGROUNDS, mix(hex, "#ffffff", 0.12)], 4.5, -1);
  const textDark = ensureContrast(hex, [...DARK_BACKGROUNDS, mix(hex, "#101b31", 0.22)], 4.5, 1);

  return {
    "--brand": fill,
    "--brand-foreground": foreground,
    "--brand-text": `light-dark(${textLight}, ${textDark})`,
  };
}
