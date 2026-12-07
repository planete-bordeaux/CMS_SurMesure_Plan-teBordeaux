/**
 * Génère les visuels originaux du site de démonstration (Hôtel Démo) :
 * illustrations « affiche de voyage » en SVG, rendues en WebP par Chromium,
 * logo SVG et carte du restaurant en PDF. Aucun visuel tiers, aucun droit à gérer.
 *
 * Usage : pnpm tsx scripts/generate-demo-media.ts
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const OUT = join(process.cwd(), "demo-site/site/assets/medias");

// Générateur pseudo-aléatoire déterministe : les images sont identiques à chaque exécution.
function rng(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

/** Ligne de crête de montagne (polygone fermé vers le bas). */
function ridge(w: number, h: number, base: number, amp: number, peaks: number, seed: number) {
  const r = rng(seed);
  const pts: string[] = [];
  const steps = peaks * 6;
  for (let i = 0; i <= steps; i++) {
    const x = (i / steps) * w;
    const main = Math.sin((i / steps) * Math.PI * peaks + r() * 0.6) * 0.5 + 0.5;
    const detail = (r() - 0.5) * 0.35;
    const y = base - (main * 0.8 + detail) * amp;
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return `M0,${h} L${pts.join(" L")} L${w},${h} Z`;
}

const grain = (id = "grain", opacity = 0.09) => `
  <filter id="${id}" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" stitchTiles="stitch"/>
    <feColorMatrix type="saturate" values="0"/>
    <feComponentTransfer><feFuncA type="table" tableValues="0 ${opacity}"/></feComponentTransfer>
    <feBlend mode="overlay" in2="SourceGraphic"/>
  </filter>`;

function lakeScene(w: number, h: number, palette: { skyTop: string; skyBottom: string; sun: string; m: string[]; water: string; waterDeep: string }, seed: number, extras = "") {
  const horizon = h * 0.6;
  const layers = palette.m
    .map((color, i) => {
      const base = horizon - i * h * 0.02 + h * 0.01;
      const amp = h * (0.34 - i * 0.07);
      return `<path d="${ridge(w, horizon + 2, base, amp, 2 + i, seed + i * 11)}" fill="${color}"/>`;
    })
    .reverse()
    .join("");
  const reflection = palette.m
    .map((color, i) => {
      const base = horizon - i * h * 0.02 + h * 0.01;
      const amp = h * (0.34 - i * 0.07);
      return `<path d="${ridge(w, horizon + 2, base, amp, 2 + i, seed + i * 11)}" fill="${color}" opacity="0.35"/>`;
    })
    .reverse()
    .join("");
  const r = rng(seed + 99);
  const shimmer = Array.from({ length: 40 }, () => {
    const y = horizon + 8 + r() * (h - horizon - 16);
    const x = r() * w;
    const len = 30 + r() * 180;
    return `<rect x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="${len.toFixed(0)}" height="${(1.5 + r() * 2).toFixed(1)}" rx="1" fill="#fff" opacity="${(0.08 + r() * 0.18).toFixed(2)}"/>`;
  }).join("");
  return `
  <svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${palette.skyTop}"/><stop offset="1" stop-color="${palette.skyBottom}"/></linearGradient>
      <linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${palette.water}"/><stop offset="1" stop-color="${palette.waterDeep}"/></linearGradient>
      <radialGradient id="sunGlow"><stop offset="0" stop-color="${palette.sun}" stop-opacity="0.9"/><stop offset="1" stop-color="${palette.sun}" stop-opacity="0"/></radialGradient>
      ${grain()}
    </defs>
    <g filter="url(#grain)">
      <rect width="${w}" height="${h}" fill="url(#sky)"/>
      <circle cx="${w * 0.68}" cy="${horizon - h * 0.27}" r="${h * 0.3}" fill="url(#sunGlow)"/>
      <circle cx="${w * 0.68}" cy="${horizon - h * 0.27}" r="${h * 0.07}" fill="${palette.sun}"/>
      ${layers}
      <rect y="${horizon}" width="${w}" height="${h - horizon}" fill="url(#water)"/>
      <g transform="translate(0 ${horizon * 2}) scale(1 -1)" opacity="0.9">${reflection}</g>
      <ellipse cx="${w * 0.68}" cy="${horizon + h * 0.12}" rx="${w * 0.03}" ry="${h * 0.14}" fill="${palette.sun}" opacity="0.25"/>
      ${shimmer}
      ${extras}
    </g>
  </svg>`;
}

function room(w: number, h: number, p: { wall: string; wallShade: string; floor: string; bed: string; accent: string; view: string }, seed: number, variant: "classic" | "superior" | "suite") {
  const win = variant === "suite" ? { x: w * 0.08, y: h * 0.12, w: w * 0.84, h: h * 0.5 } : { x: w * 0.56, y: h * 0.14, w: w * 0.34, h: h * 0.46 };
  const view = lakeScene(Math.round(win.w), Math.round(win.h), {
    skyTop: variant === "suite" ? "#f3b28a" : "#bcd7e6",
    skyBottom: variant === "suite" ? "#fde6c8" : "#eef3ec",
    sun: variant === "suite" ? "#ffd9a8" : "#fff7e0",
    m: variant === "suite" ? ["#8c6f86", "#a98a99", "#c7a8a8"] : ["#6f8fa3", "#8fa9b8", "#b2c6cf"],
    water: variant === "suite" ? "#c9929a" : "#7fa6b8",
    waterDeep: variant === "suite" ? "#7c5f78" : "#557f95",
  }, seed)
    .replace(/<svg[^>]*>/, "")
    .replace("</svg>", "")
    .replace(/id="(sky|water|sunGlow|grain)"/g, 'id="v$1"')
    .replace(/url\(#(sky|water|sunGlow|grain)\)/g, "url(#v$1)");
  const bedY = h * 0.6;
  const bedX = variant === "suite" ? w * 0.1 : w * 0.08;
  const bedW = variant === "suite" ? w * 0.36 : w * 0.44;
  return `
  <svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>
      <linearGradient id="wall" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.wall}"/><stop offset="1" stop-color="${p.wallShade}"/></linearGradient>
      <radialGradient id="lamp" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#ffe7b8" stop-opacity="0.85"/><stop offset="1" stop-color="#ffe7b8" stop-opacity="0"/></radialGradient>
      <linearGradient id="light" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
      ${grain("g2", 0.1)}
    </defs>
    <g filter="url(#g2)">
      <rect width="${w}" height="${h}" fill="url(#wall)"/>
      <rect y="${h * 0.8}" width="${w}" height="${h * 0.2}" fill="${p.floor}"/>
      <rect x="${win.x - 14}" y="${win.y - 14}" width="${win.w + 28}" height="${win.h + 28}" rx="6" fill="#f7f1e8"/>
      <svg x="${win.x}" y="${win.y}" width="${win.w}" height="${win.h}" viewBox="0 0 ${Math.round(win.w)} ${Math.round(win.h)}">${view}</svg>
      <rect x="${win.x + win.w / 2 - 5}" y="${win.y}" width="10" height="${win.h}" fill="#f7f1e8"/>
      <polygon points="${win.x},${win.y + win.h} ${win.x + win.w},${win.y + win.h} ${win.x + win.w * 1.2},${h * 0.8} ${win.x - win.w * 0.2},${h * 0.8}" fill="url(#light)" opacity="0.6"/>
      <circle cx="${bedX + bedW + w * 0.07}" cy="${bedY - h * 0.08}" r="${h * 0.16}" fill="url(#lamp)"/>
      <rect x="${bedX + bedW + w * 0.04}" y="${bedY + h * 0.02}" width="${w * 0.07}" height="${h * 0.18}" rx="6" fill="${p.accent}" opacity="0.9"/>
      <path d="M${bedX + bedW + w * 0.055},${bedY - h * 0.12} h${w * 0.04} l${w * 0.012},${h * 0.07} h-${w * 0.064} z" fill="#f4e3c3"/>
      <rect x="${bedX + bedW + w * 0.072}" y="${bedY - h * 0.05}" width="4" height="${h * 0.07}" fill="#8a7358"/>
      <rect x="${bedX}" y="${bedY - h * 0.2}" width="${bedW}" height="${h * 0.22}" rx="18" fill="${p.accent}"/>
      <rect x="${bedX - 10}" y="${bedY}" width="${bedW + 20}" height="${h * 0.17}" rx="14" fill="${p.bed}"/>
      <rect x="${bedX - 10}" y="${bedY + h * 0.06}" width="${bedW + 20}" height="${h * 0.06}" fill="${p.accent}" opacity="0.35"/>
      <rect x="${bedX + bedW * 0.08}" y="${bedY - h * 0.06}" width="${bedW * 0.38}" height="${h * 0.08}" rx="16" fill="#fbf8f2"/>
      <rect x="${bedX + bedW * 0.54}" y="${bedY - h * 0.06}" width="${bedW * 0.38}" height="${h * 0.08}" rx="16" fill="#fbf8f2"/>
      <ellipse cx="${w * 0.5}" cy="${h * 0.93}" rx="${w * 0.3}" ry="${h * 0.04}" fill="#000" opacity="0.06"/>
      ${
        variant === "suite"
          ? `<rect x="${w * 0.6}" y="${h * 0.66}" width="${w * 0.3}" height="${h * 0.12}" rx="20" fill="${p.accent}"/><rect x="${w * 0.6}" y="${h * 0.6}" width="${w * 0.3}" height="${h * 0.1}" rx="18" fill="${p.bed}"/>`
          : `<g transform="translate(${w * 0.95} ${h * 0.62})"><rect x="-18" y="40" width="36" height="${h * 0.14}" rx="6" fill="#b98c6a"/><ellipse cx="0" cy="20" rx="46" ry="60" fill="#6f8f6a"/><ellipse cx="-24" cy="0" rx="26" ry="44" fill="#86a37f"/></g>`
      }
    </g>
  </svg>`;
}

function restaurant(w: number, h: number) {
  const r = rng(7);
  const plates = [
    { x: 0.3, y: 0.42, food: ["#7da35a", "#e5a34d", "#c9563a"] },
    { x: 0.66, y: 0.58, food: ["#e8c77d", "#5f8b4e", "#b04a3a"] },
  ]
    .map(
      (p) => `
      <g transform="translate(${w * p.x} ${h * p.y})">
        <circle r="${h * 0.24}" fill="#000" opacity="0.08" transform="translate(10 14)"/>
        <circle r="${h * 0.24}" fill="#f8f5ef"/>
        <circle r="${h * 0.17}" fill="#efe9df"/>
        ${p.food
          .map((c, i) => `<ellipse cx="${(r() - 0.5) * h * 0.14}" cy="${(r() - 0.5) * h * 0.1}" rx="${h * (0.05 + i * 0.012)}" ry="${h * 0.04}" fill="${c}" transform="rotate(${r() * 180})"/>`)
          .join("")}
        ${Array.from({ length: 7 }, () => `<circle cx="${(r() - 0.5) * h * 0.18}" cy="${(r() - 0.5) * h * 0.18}" r="${3 + r() * 4}" fill="#3f6b3a"/>`).join("")}
      </g>`,
    )
    .join("");
  return `
  <svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>
      <linearGradient id="table" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d9c7ab"/><stop offset="1" stop-color="#bda283"/></linearGradient>
      ${grain("g3", 0.14)}
    </defs>
    <g filter="url(#g3)">
      <rect width="${w}" height="${h}" fill="url(#table)"/>
      ${Array.from({ length: 14 }, (_, i) => `<rect y="${(i / 14) * h}" width="${w}" height="2" fill="#000" opacity="0.035"/>`).join("")}
      <rect x="${w * 0.12}" y="-10" width="${w * 0.36}" height="${h + 20}" fill="#f1ebe0" opacity="0.55" transform="rotate(-8 ${w / 2} ${h / 2})"/>
      ${plates}
      <g fill="#c8c1b4"><rect x="${w * 0.12}" y="${h * 0.24}" width="10" height="${h * 0.36}" rx="5"/><rect x="${w * 0.47}" y="${h * 0.24}" width="10" height="${h * 0.36}" rx="5"/><rect x="${w * 0.84}" y="${h * 0.4}" width="10" height="${h * 0.36}" rx="5"/></g>
      <circle cx="${w * 0.5}" cy="${h * 0.16}" r="${h * 0.07}" fill="#fff" opacity="0.5" stroke="#fff" stroke-width="4"/>
      <circle cx="${w * 0.84}" cy="${h * 0.2}" r="${h * 0.06}" fill="#b2334d" opacity="0.55" stroke="#fff" stroke-opacity="0.7" stroke-width="4"/>
    </g>
  </svg>`;
}

function spa(w: number, h: number) {
  const ripples = Array.from({ length: 7 }, (_, i) => `<ellipse cx="${w * 0.36}" cy="${h * 0.7}" rx="${60 + i * 70}" ry="${20 + i * 24}" fill="none" stroke="#fff" stroke-opacity="${0.35 - i * 0.04}" stroke-width="2"/>`).join("");
  const stones = [
    { y: 0.62, rx: 0.16, ry: 0.07, c: "#3c4a4a" },
    { y: 0.5, rx: 0.13, ry: 0.06, c: "#566665" },
    { y: 0.4, rx: 0.1, ry: 0.05, c: "#6f7f7c" },
    { y: 0.32, rx: 0.07, ry: 0.04, c: "#8a9995" },
  ]
    .map((s) => `<ellipse cx="${w * 0.64}" cy="${h * s.y}" rx="${w * s.rx}" ry="${h * s.ry}" fill="${s.c}"/><ellipse cx="${w * 0.62}" cy="${h * (s.y - 0.02)}" rx="${w * s.rx * 0.6}" ry="${h * s.ry * 0.4}" fill="#fff" opacity="0.08"/>`)
    .join("");
  return `
  <svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfe3df"/><stop offset="1" stop-color="#5f8f8d"/></linearGradient>
      ${grain("g4", 0.1)}
    </defs>
    <g filter="url(#g4)">
      <rect width="${w}" height="${h}" fill="url(#bg)"/>
      ${ripples}
      <ellipse cx="${w * 0.64}" cy="${h * 0.72}" rx="${w * 0.2}" ry="${h * 0.05}" fill="#000" opacity="0.12"/>
      ${stones}
      <g stroke="#3f6b58" stroke-width="3" fill="#7fa58c">
        <path d="M${w * 0.1},${h * 0.1} C${w * 0.2},${h * 0.2} ${w * 0.25},${h * 0.35} ${w * 0.22},${h * 0.5}" fill="none"/>
        ${[0.18, 0.26, 0.34, 0.42].map((t, i) => `<ellipse cx="${w * (0.14 + t * 0.2) + (i % 2 ? 26 : -26)}" cy="${h * (0.12 + t * 0.8)}" rx="22" ry="30" transform="rotate(${i % 2 ? 30 : -30} ${w * (0.14 + t * 0.2) + (i % 2 ? 26 : -26)} ${h * (0.12 + t * 0.8)})"/>`).join("")}
      </g>
    </g>
  </svg>`;
}

function ponton(w: number, h: number) {
  const scene = lakeScene(w, h, { skyTop: "#2d3a5c", skyBottom: "#e69a6f", sun: "#ffcf8a", m: ["#2f3550", "#4a4a6a", "#7a6478"], water: "#b07a78", waterDeep: "#2c3350" }, 21);
  const planks = Array.from({ length: 12 }, (_, i) => {
    const t = i / 12;
    const y = h * (0.66 + t * 0.34);
    const half = w * (0.02 + t * 0.2);
    return `<rect x="${w * 0.5 - half}" y="${y}" width="${half * 2}" height="${3 + t * 10}" fill="#1f1a24" opacity="0.5"/>`;
  }).join("");
  return scene.replace(
    "</g>\n  </svg>",
    `<polygon points="${w * 0.48},${h * 0.66} ${w * 0.52},${h * 0.66} ${w * 0.72},${h} ${w * 0.28},${h}" fill="#5a4136"/>${planks}<rect x="${w * 0.47}" y="${h * 0.6}" width="6" height="${h * 0.08}" fill="#2b1f1d"/><rect x="${w * 0.526}" y="${h * 0.6}" width="6" height="${h * 0.08}" fill="#2b1f1d"/></g>\n  </svg>`,
  );
}

function ogImage(w: number, h: number) {
  const scene = lakeScene(w, h, { skyTop: "#9cc3db", skyBottom: "#f6e7d3", sun: "#fff4dc", m: ["#4f6f86", "#7894a8", "#a9bfcc"], water: "#6f9ab0", waterDeep: "#3f6a82" }, 3);
  return scene.replace(
    "</g>\n  </svg>",
    `<rect width="${w}" height="${h}" fill="#0b1a26" opacity="0.18"/>
     <text x="${w / 2}" y="${h * 0.44}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="96" fill="#fff" letter-spacing="2">Hôtel Démo</text>
     <text x="${w / 2}" y="${h * 0.56}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="26" fill="#fff" opacity="0.9" letter-spacing="8">AU BORD DU LAC</text>
     </g>\n  </svg>`,
  );
}

const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 64" width="240" height="64">
  <g fill="none" stroke="#1f4e5f" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
    <path d="M6 44 L20 22 L28 32 L38 16 L54 44"/>
    <path d="M6 52 q6 -4 12 0 t12 0 t12 0 t12 0"/>
  </g>
  <text x="66" y="40" font-family="Georgia, 'Times New Roman', serif" font-size="27" fill="#1f4e5f" letter-spacing="0.5">Hôtel Démo</text>
  <text x="67" y="56" font-family="Helvetica, Arial, sans-serif" font-size="9" fill="#1f4e5f" letter-spacing="3.2" opacity="0.8">AU BORD DU LAC</text>
</svg>
`;

const MENU_HTML = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><style>
  @page { size: A4; margin: 0; }
  body { margin: 0; font-family: Georgia, serif; color: #23323a; background: #f7f2ea; }
  .page { padding: 64px 72px; height: 1123px; box-sizing: border-box; border: 18px solid #fff; }
  h1 { font-weight: 400; font-size: 44px; text-align: center; margin: 0; letter-spacing: 1px; }
  .sub { text-align: center; font-family: Helvetica, Arial, sans-serif; font-size: 11px; letter-spacing: 4px; text-transform: uppercase; margin: 10px 0 40px; color: #6d7b80; }
  h2 { font-weight: 400; font-style: italic; font-size: 24px; border-bottom: 1px solid #d9cfc0; padding-bottom: 8px; margin: 32px 0 14px; }
  .item { display: flex; justify-content: space-between; gap: 24px; margin: 12px 0; }
  .item b { font-weight: 400; font-size: 17px; } .item span { font-family: Helvetica, Arial, sans-serif; font-size: 12px; color: #6d7b80; display: block; margin-top: 3px; }
  .price { font-family: Helvetica, Arial, sans-serif; font-size: 14px; white-space: nowrap; }
  .foot { text-align: center; margin-top: 48px; font-family: Helvetica, Arial, sans-serif; font-size: 10px; color: #8a969a; letter-spacing: 1px; }
</style></head><body><div class="page">
  <h1>La Table du Lac</h1><p class="sub">Carte de saison · Hôtel Démo</p>
  <h2>Pour commencer</h2>
  <div class="item"><div><b>Féra du lac marinée</b><span>agrumes, fenouil croquant, huile d'herbes</span></div><div class="price">19 €</div></div>
  <div class="item"><div><b>Velouté de courge</b><span>noisettes torréfiées, crème crue du Chablais</span></div><div class="price">14 €</div></div>
  <h2>Plats</h2>
  <div class="item"><div><b>Omble chevalier</b><span>beurre blanc au vin de Savoie, légumes du potager</span></div><div class="price">34 €</div></div>
  <div class="item"><div><b>Volaille fermière rôtie</b><span>polenta crémeuse, jus corsé, champignons des bois</span></div><div class="price">31 €</div></div>
  <div class="item"><div><b>Risotto d'épeautre</b><span>légumes de saison, parmesan affiné 24 mois</span></div><div class="price">26 €</div></div>
  <h2>Douceurs</h2>
  <div class="item"><div><b>Tarte fine aux pommes</b><span>caramel au beurre salé, glace vanille</span></div><div class="price">12 €</div></div>
  <div class="item"><div><b>Fromages de nos alpages</b><span>sélection du moment, confiture de cerises noires</span></div><div class="price">15 €</div></div>
  <p class="foot">Prix nets, service compris · Menu fictif de démonstration</p>
</div></body></html>`;

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage();

  const images: Array<[string, number, number, string]> = [
    ["lac-matin.webp", 2000, 1250, lakeScene(2000, 1250, { skyTop: "#a9c9df", skyBottom: "#f8e4cf", sun: "#fff3d6", m: ["#4d6b80", "#7390a4", "#a4bccb"], water: "#77a1b6", waterDeep: "#3d6780" }, 5)],
    ["chambre-classique.webp", 1600, 1067, room(1600, 1067, { wall: "#efe6da", wallShade: "#d9cbb8", floor: "#b99a78", bed: "#fbf7f0", accent: "#b88f6d", view: "" }, 12, "classic")],
    ["chambre-superieure.webp", 1600, 1067, room(1600, 1067, { wall: "#dfe5d8", wallShade: "#c3cdb8", floor: "#a78a6c", bed: "#f8f6f0", accent: "#6f8a6a", view: "" }, 18, "superior")],
    ["suite-panoramique.webp", 1600, 1067, room(1600, 1067, { wall: "#e9dfd6", wallShade: "#cdbfb4", floor: "#8f735f", bed: "#faf6ef", accent: "#8a5f5a", view: "" }, 31, "suite")],
    ["restaurant.webp", 1600, 1067, restaurant(1600, 1067)],
    ["spa.webp", 1600, 1067, spa(1600, 1067)],
    ["ponton-soir.webp", 1600, 1067, ponton(1600, 1067)],
    ["og-accueil.webp", 1200, 630, ogImage(1200, 630)],
  ];

  for (const [name, w, h, svg] of images) {
    await page.setViewportSize({ width: w, height: h });
    await page.setContent(`<html><body style="margin:0">${svg}</body></html>`);
    const png = await page.screenshot({ type: "png" });
    const webp = await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext("2d")!.drawImage(img, 0, 0);
      return canvas.toDataURL("image/webp", 0.82).split(",")[1]!;
    }, png.toString("base64"));
    await writeFile(join(OUT, name), Buffer.from(webp, "base64"));
    console.info(`✓ ${name}`);
  }

  await writeFile(join(OUT, "logo-hotel-demo.svg"), LOGO);
  console.info("✓ logo-hotel-demo.svg");

  await page.setViewportSize({ width: 794, height: 1123 });
  await page.setContent(MENU_HTML);
  await writeFile(join(OUT, "carte-restaurant.pdf"), await page.pdf({ format: "A4", printBackground: true }));
  console.info("✓ carte-restaurant.pdf");

  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
