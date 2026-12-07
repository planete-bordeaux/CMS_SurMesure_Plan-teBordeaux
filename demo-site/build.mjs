#!/usr/bin/env node
/**
 * Générateur statique de l'Hôtel Démo — zéro dépendance.
 *
 * C'est le « vrai » build du site client : l'hébergeur (Cloudflare Pages, Vercel…)
 * l'exécute à chaque commit. Le CMS, lui, ne le connaît pas : il se contente
 * d'écrire les fichiers de content/ et site/assets/.
 *
 * Usage : node build.mjs [dossier-de-sortie]   (par défaut : dist)
 */
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { activeSeason, resolveContent, seasonIdsOf } from "./seasons.mjs";

const ROOT = dirname(fileURLToPath(import.meta.url));
const OUT = process.argv[2] ?? join(ROOT, "dist");
const LOCALES = ["fr", "en"];
// Langue par défaut : un champ traduit vide en reprend la valeur (site.locale_fallback).
const DEFAULT_LOCALE = "fr";

// ——— Mini-lecteur YAML (sous-ensemble : scalaires, listes, objets, blocs |) ———
function parseScalar(raw) {
  const value = raw.replace(/\s+#.*$/, "").trim();
  if (value === "" || value === "~" || value === "null") return null;
  if (value === "true") return true;
  if (value === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  if (value.startsWith('"')) return JSON.parse(value.match(/^"(?:[^"\\]|\\.)*"/)[0]);
  if (value.startsWith("'")) return value.match(/^'((?:[^']|'')*)'/)[1].replace(/''/g, "'");
  if (value.startsWith("[")) return value.slice(1, -1).split(",").map((s) => parseScalar(s)).filter((v) => v !== null);
  return value;
}

function parseYaml(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n").filter((l) => l.trim() && !l.trim().startsWith("#"));
  let i = 0;
  const indentOf = (l) => l.match(/^ */)[0].length;
  function block(indent) {
    if (i >= lines.length) return null;
    const first = lines[i].trim();
    if (first.startsWith("- ") || first === "-") {
      const list = [];
      while (i < lines.length && indentOf(lines[i]) === indent && lines[i].trim().startsWith("-")) {
        const content = lines[i].trim().slice(1).trim();
        if (/^[\w-]+:(\s|$)/.test(content)) {
          // Élément objet : on réécrit la ligne sans le tiret et on lit le bloc.
          lines[i] = " ".repeat(indent + 2) + content;
          list.push(block(indent + 2));
        } else {
          i++;
          list.push(parseScalar(content));
        }
      }
      return list;
    }
    const obj = {};
    while (i < lines.length && indentOf(lines[i]) === indent) {
      const line = lines[i].trim();
      const match = line.match(/^([\w-]+):\s*(.*)$/);
      if (!match) break;
      i++;
      const [, key, rest] = match;
      if (rest === "|" || rest === "|-" || rest === ">" || rest === ">-") {
        const parts = [];
        const inner = i < lines.length ? indentOf(lines[i]) : 0;
        while (i < lines.length && indentOf(lines[i]) >= inner && inner > indent) parts.push(lines[i++].slice(inner));
        obj[key] = parts.join(rest.startsWith(">") ? " " : "\n") + (rest.endsWith("-") ? "" : "\n");
      } else if (rest.replace(/\s+#.*$/, "") === "") {
        obj[key] = i < lines.length && indentOf(lines[i]) > indent ? block(indentOf(lines[i])) : null;
      } else {
        obj[key] = parseScalar(rest);
      }
    }
    return obj;
  }
  return block(0) ?? {};
}

function parseMarkdown(text) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  return match ? { data: parseYaml(match[1]), body: match[2] } : { data: {}, body: text };
}

// ——— Mini-rendu Markdown ———
const escapeHtml = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
function inline(s) {
  return escapeHtml(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/\[(.+?)\]\((https?:\/\/[^)\s]+|\/[^)\s]*)\)/g, '<a href="$2">$1</a>');
}
function markdown(md) {
  return md
    .trim()
    .split(/\n{2,}/)
    .map((block) => {
      if (/^#{1,3} /.test(block)) {
        const level = block.match(/^#+/)[0].length + 1;
        return `<h${level}>${inline(block.replace(/^#+ /, ""))}</h${level}>`;
      }
      if (/^[-*] /m.test(block)) return `<ul>${block.split("\n").map((l) => `<li>${inline(l.replace(/^[-*] /, ""))}</li>`).join("")}</ul>`;
      return `<p>${inline(block).replace(/\n/g, "<br>")}</p>`;
    })
    .join("\n");
}

// ——— Lecture du contenu ———
const readJson = async (p) => JSON.parse(await readFile(join(ROOT, p), "utf8"));
async function listDir(p) {
  try {
    return (await readdir(join(ROOT, p))).filter((f) => !f.startsWith("."));
  } catch {
    return [];
  }
}

const t = {
  fr: { rooms: "Nos chambres", perNight: "par nuit", from: "À partir de", offers: "Offres du moment", until: "jusqu'au", book: "Réserver", closed: "L'hôtel est fermé pour la saison. Réouverture le", contact: "Contact", hours: "Horaires", people: "pers.", lake: "Vue lac", menu: "Voir la carte" },
  en: { rooms: "Our rooms", perNight: "per night", from: "From", offers: "Current offers", until: "until", book: "Book", closed: "The hotel is closed for the season. Reopening on", contact: "Contact", hours: "Opening hours", people: "guests", lake: "Lake view", menu: "See the menu" },
};

const date = (iso, locale) => {
  try {
    return new Intl.DateTimeFormat(locale === "fr" ? "fr-FR" : "en-GB", { dateStyle: "long" }).format(new Date(iso));
  } catch {
    return iso;
  }
};

function layout({ locale, page, commun, reglages, body, alternates, season }) {
  const bandeau = reglages.bandeau?.actif && reglages.bandeau.texte
    ? `<div class="bandeau" style="background:${escapeHtml(reglages.bandeau.couleur || "#1f4e5f")}">${escapeHtml(reglages.bandeau.texte)}</div>`
    : "";
  const nav = (commun.menu ?? []).map((m) => `<a href="${escapeHtml(m.lien)}">${escapeHtml(m.texte)}</a>`).join("");
  const other = LOCALES.filter((l) => l !== locale).map((l) => `<a class="lang" href="${escapeHtml(alternates[l] ?? `/${l}/`)}" hreflang="${l}">${l.toUpperCase()}</a>`).join("");
  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(page.seo?.title ?? page.page)}</title>
<meta name="description" content="${escapeHtml(page.seo?.description ?? "")}">
<meta property="og:title" content="${escapeHtml(page.seo?.title ?? page.page)}">
<meta property="og:description" content="${escapeHtml(page.seo?.description ?? "")}">
${page.seo?.og_image ? `<meta property="og:image" content="${escapeHtml(page.seo.og_image)}">` : ""}
<link rel="icon" href="/assets/medias/logo-hotel-demo.svg">
<style>${CSS}</style>
</head>
<body${season ? ` data-season="${season}"` : ""}>
${bandeau}
<header class="top"><a href="/${locale}/" class="logo"><img src="/assets/medias/logo-hotel-demo.svg" alt="Hôtel Démo" width="180" height="48"></a><nav>${nav}${other}<a class="btn" href="${escapeHtml(reglages.reservation ?? "#")}">${escapeHtml(commun.bouton_reserver ?? t[locale].book)}</a></nav></header>
${body}
<footer>
  <div><strong>Hôtel Démo</strong><p>${escapeHtml(reglages.coordonnees?.adresse ?? "").replace(/\n/g, "<br>")}</p><p><a href="tel:${escapeHtml((reglages.coordonnees?.telephone ?? "").replace(/\s/g, ""))}">${escapeHtml(reglages.coordonnees?.telephone ?? "")}</a><br><a href="mailto:${escapeHtml(reglages.coordonnees?.email ?? "")}">${escapeHtml(reglages.coordonnees?.email ?? "")}</a></p></div>
  <div><strong>${t[locale].hours}</strong>${(reglages.horaires ?? []).map((h) => `<p>${escapeHtml(h.service)} · ${escapeHtml(h.horaire)}</p>`).join("")}</div>
  <div class="mention">${commun.mention ?? ""}</div>
</footer>
</body>
</html>
`;
}

const CSS = `
*{box-sizing:border-box}body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;color:#1d2b33;background:#f8f5ef;line-height:1.6}
a{color:inherit}img{max-width:100%;display:block}
.bandeau{color:#fff;text-align:center;font-size:14px;padding:10px 16px;letter-spacing:.02em}
.top{display:flex;align-items:center;justify-content:space-between;gap:24px;padding:18px 5vw;position:sticky;top:0;background:rgba(248,245,239,.92);backdrop-filter:blur(8px);z-index:2;border-bottom:1px solid rgba(0,0,0,.06)}
.top nav{display:flex;gap:22px;align-items:center;flex-wrap:wrap;font-size:15px}.top nav a{text-decoration:none}.lang{opacity:.6;font-size:13px}
.btn{background:#1f4e5f;color:#fff!important;padding:9px 18px;border-radius:999px}
.hero{position:relative;min-height:72vh;display:flex;align-items:flex-end;color:#fff;overflow:hidden}
.hero img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.hero::after{content:"";position:absolute;inset:0;background:linear-gradient(transparent 30%,rgba(10,25,35,.55))}
.hero div{position:relative;z-index:1;padding:0 5vw 8vh;max-width:900px}
h1,h2,h3{font-family:Georgia,"Times New Roman",serif;font-weight:400;line-height:1.15}
.hero h1{font-size:calc(clamp(40px,7vw,84px) * var(--triaina-taille, 100) / 100);margin:0 0 12px}.hero p{font-size:clamp(17px,2vw,21px);margin:0;max-width:640px;opacity:.95}
section{padding:72px 5vw;max-width:1200px;margin:0 auto}.texte{--fs:19px;max-width:760px}
.texte[data-triaina-largeur]{max-width:calc(var(--triaina-largeur) * 1px)}.texte[data-triaina-hauteur]{min-height:calc(var(--triaina-hauteur) * 1px)}
@media (min-width:992px){[data-triaina-offset][style*="--triaina-"]{translate:var(--triaina-x,0) var(--triaina-y,0)}}
.citation{--fs:clamp(32px,5vw,56px);font-family:Georgia,serif;text-align:center;line-height:1.15;padding:40px 0}
.texte,.citation{font-size:calc(var(--fs) * var(--triaina-taille, 100) / 100)}
[data-triaina-police=serif]{font-family:Georgia,"Times New Roman",serif}[data-triaina-police=sans]{font-family:system-ui,-apple-system,sans-serif}
[data-triaina-fond]{border-radius:18px;padding-inline:32px}[data-triaina-fond=brume]{background:#eef2f6}[data-triaina-fond=nuit]{background:#0b1428;color:#fff}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:28px}
.card{background:#fff;border-radius:18px;overflow:hidden;box-shadow:0 10px 30px -12px rgba(0,0,0,.15)}.card img{aspect-ratio:3/2;object-fit:cover;width:100%}
.card div{padding:20px 22px}.card h3{margin:0 0 6px;font-size:24px}.meta{font-size:14px;opacity:.7}.price{font-size:18px;margin-top:10px}
.tags{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}.tags span{font-size:12px;background:#eef2f0;padding:3px 10px;border-radius:99px}
.gallery{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px}.gallery img{border-radius:14px;aspect-ratio:3/2;object-fit:cover;width:100%}
.closed{background:#fff3e6;border-radius:14px;padding:18px 22px;margin-bottom:24px}
footer{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:24px;padding:48px 5vw;background:#1f2e36;color:#dfe6e8;font-size:15px}footer p{margin:6px 0}.mention{opacity:.7;font-size:13px;align-self:end}
`;

async function build() {
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  const reglages = await readJson("content/reglages.json");
  const offresRaw = parseYaml(await readFile(join(ROOT, "content/offres.yml"), "utf8"));
  const pagesBySlug = {};

  for (const locale of LOCALES) {
    for (const file of await listDir(`content/pages/${locale}`)) {
      if (!file.endsWith(".json")) continue;
      const slug = file.replace(/\.json$/, "");
      (pagesBySlug[slug] ??= {})[locale] = await readJson(`content/pages/${locale}/${file}`);
    }
  }

  // Saisons : une version du site par saison. Un vrai serveur (Railway…) fusionne à chaque requête ;
  // ici on précalcule chaque saison et l'hébergeur de démo choisit la bonne à chaque requête.
  const calendar = await readJson("content/saisons.json").catch(() => null);
  const seasonIds = calendar ? seasonIdsOf(calendar) : [];
  const buildSeason = calendar ? activeSeason(calendar).season : null;

  for (const season of [null, ...seasonIds]) {
    // Racine : la saison du jour au moment de la publication (site statique). __saisons/<id> : chaque saison.
    const out = season ? join(OUT, "__saisons", season) : OUT;
    await renderSite(out, season === null ? buildSeason : season, { reglages, offresRaw, pagesBySlug, seasonIds });
  }

  await writeFile(join(OUT, "index.html"), `<!doctype html><meta http-equiv="refresh" content="0; url=/fr/"><link rel="canonical" href="/fr/">`);
  if (calendar) await writeFile(join(OUT, "saisons.json"), JSON.stringify(calendar));
  await cp(join(ROOT, "site/assets"), join(OUT, "assets"), { recursive: true });
  console.info(`Site généré dans ${OUT}${seasonIds.length ? ` (saisons : ${seasonIds.join(", ")})` : ""}`);
}

async function renderSite(OUT, season, { reglages, offresRaw, pagesBySlug, seasonIds }) {
  const offresFile = resolveContent(offresRaw, { season, seasonIds }).data;
  for (const locale of LOCALES) {
    const commun = await readJson(`content/commun/${locale}.json`).catch(() => ({}));
    const chambres = [];
    for (const file of await listDir(`content/chambres/${locale}`)) {
      if (!file.endsWith(".md")) continue;
      const { data, body } = parseMarkdown(await readFile(join(ROOT, `content/chambres/${locale}/${file}`), "utf8"));
      chambres.push({ ...data, body });
    }
    chambres.sort((a, b) => (a.prix ?? 0) - (b.prix ?? 0));

    for (const [slug, versions] of Object.entries(pagesBySlug)) {
      if (!versions[locale]) continue;
      // Contenu commun + variantes de la saison ; un champ vide reprend la langue par défaut.
      const page = resolveContent(versions[locale], { season, seasonIds, defaultDoc: locale === DEFAULT_LOCALE ? null : versions[DEFAULT_LOCALE] }).data;
      const alternates = Object.fromEntries(Object.entries(versions).map(([l, p]) => [l, p.url]));
      const tr = t[locale];
      let body = `<section class="hero" style="padding:0;max-width:none">${page.hero?.image ? `<img src="${escapeHtml(page.hero.image)}" alt="">` : ""}<div><h1 data-triaina-style="hero.apparence"${page.hero?.apparence?.taille ? ` data-triaina-taille="${escapeHtml(page.hero.apparence.taille)}" style="--triaina-taille:${escapeHtml(page.hero.apparence.taille)}"` : ""}>${escapeHtml(page.hero?.titre ?? page.page)}</h1>${page.hero?.accroche ? `<p>${escapeHtml(page.hero.accroche)}</p>` : ""}</div></section>`;
      if (!reglages.saison?.ouvert && reglages.saison?.reouverture) {
        body += `<section style="padding-bottom:0"><div class="closed">${tr.closed} ${escapeHtml(date(reglages.saison.reouverture, locale))}.</div></section>`;
      }
      // Repères de l'édition visuelle du CMS : data-triaina-list sur le conteneur, data-triaina-item sur chaque
      // élément (dupliquer, déplacer, supprimer depuis l'aperçu), data-triaina sur chaque champ (voir docs/EDITION-VISUELLE.md).
      if (page.textes?.length) {
        // Position libre : data-triaina-offset désigne le champ { x, y } ; le site l'applique par variables CSS
        // (--triaina-x / --triaina-y), en vue ordinateur seulement (voir la règle @media du CSS).
        // Style réglable : data-triaina-style désigne le champ-objet ; chaque réglage devient --triaina-<nom> et
        // data-triaina-<nom> (même rendu que le CMS pendant l'édition), la feuille du site fait le reste.
        const offset = (item, i) => {
          const x = Number(item.decalage?.x) || 0;
          const y = Number(item.decalage?.y) || 0;
          const vars = [];
          if (x || y) vars.push(`--triaina-x:${x}px`, `--triaina-y:${y}px`);
          const style = item.apparence ?? {};
          const attrs = [];
          for (const name of ["taille", "largeur", "hauteur", "police", "fond"]) {
            const value = style[name];
            if (value === undefined || value === null || value === "") continue;
            vars.push(`--triaina-${name}:${escapeHtml(value)}`);
            attrs.push(` data-triaina-${name}="${escapeHtml(value)}"`);
          }
          return ` data-triaina-offset="textes.${i}.decalage" data-triaina-style="textes.${i}.apparence"${attrs.join("")}${vars.length ? ` style="${vars.join(";")}"` : ""}`;
        };
        body += `<div data-triaina-list="textes">${page.textes
          .map((item, i) =>
            item.zone === "Citation"
              ? `<section class="citation" data-triaina-item="textes.${i}" data-triaina="textes.${i}.texte"${offset(item, i)}>${item.texte}</section>`
              : `<section class="texte" data-triaina-item="textes.${i}" data-triaina="textes.${i}.texte"${offset(item, i)}>${item.texte ?? ""}</section>`,
          )
          .join("")}</div>`;
      }
      if (slug === "chambres" || slug === "accueil") {
        body += `<section><h2>${tr.rooms}</h2><div class="grid">${chambres
          .map(
            (c) => `<article class="card">${c.photo ? `<img src="${escapeHtml(c.photo)}" alt="${escapeHtml(c.titre)}" loading="lazy">` : ""}<div><h3>${escapeHtml(c.titre)}</h3><div class="meta">${c.surface ?? "?"} m² · ${c.capacite ?? 2} ${tr.people}${c.vue_lac ? ` · ${tr.lake}` : ""}</div>${slug === "chambres" ? markdown(c.body ?? "") : ""}<div class="price">${tr.from} <strong>${c.prix} €</strong> ${tr.perNight}</div>${slug === "chambres" && c.equipements?.length ? `<div class="tags">${c.equipements.map((e) => `<span>${escapeHtml(e)}</span>`).join("")}</div>` : ""}</div></article>`,
          )
          .join("")}</div></section>`;
      }
      if (slug === "accueil" && offresFile.offres?.length) {
        body += `<section><h2>${tr.offers}</h2><div class="grid">${offresFile.offres
          .map(
            (o) => `<article class="card">${o.image ? `<img src="${escapeHtml(o.image)}" alt="" loading="lazy">` : ""}<div><h3>${escapeHtml(o.titre)}</h3><p>${escapeHtml(o.description ?? "")}</p><div class="price">${tr.from} <strong>${o.prix} €</strong>${o.jusqu_au ? ` · ${tr.until} ${escapeHtml(date(o.jusqu_au, locale))}` : ""}</div>${o.lien ? `<p><a class="btn" href="${escapeHtml(o.lien)}">${tr.book}</a></p>` : ""}</div></article>`,
          )
          .join("")}</div></section>`;
      }
      if (slug === "restaurant" && reglages.carte_restaurant) {
        body += `<section><a class="btn" href="${escapeHtml(reglages.carte_restaurant)}">${tr.menu}</a></section>`;
      }
      if (page.images?.length) {
        body += `<section><div class="gallery" data-triaina-list="images">${page.images
          .map((g, i) => `<img src="${escapeHtml(g.image)}" alt="${escapeHtml(g.alt ?? "")}" loading="lazy" data-triaina-item="images.${i}" data-triaina="images.${i}.image@src images.${i}.alt@alt">`)
          .join("")}</div></section>`;
      }
      const target = join(OUT, (page.url ?? `/${locale}/${slug}`).replace(/^\/+|\/+$/g, ""), "index.html");
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, layout({ locale, page, commun, reglages, body, alternates, season }));
    }
  }

}

build().catch((error) => {
  console.error(error);
  process.exit(1);
});
