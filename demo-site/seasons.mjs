/**
 * Saisons — implémentation de référence pour un site client (JavaScript, sans dépendance).
 *
 * À COPIER TELLE QUELLE dans le site : le calendrier (content/saisons.json) est écrit par le CMS
 * Triaina, ce module calcule la saison active et applique les variantes saisonnières des contenus.
 * Il donne exactement les mêmes résultats que le module du CMS (src/lib/seasons/), vérifié par un test.
 * Voir README › « Rendre un site saisonnier ».
 *
 *   import { activeSeason, resolveContent, seasonalPage } from "./seasons.mjs";
 *   const { season: active } = activeSeason(calendar);                                   // à CHAQUE requête
 *   const page = seasonalPage(doc, { url, view, active, seasonIds, defaultDoc });        // adresse, canonical
 *   const { data } = resolveContent(doc, { season: page.season, seasonIds, defaultDoc }); // contenu fusionné
 */

// ——— Saison active ———

export function todayIn(timezone, now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone ?? "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Saison d'une date (AAAA-MM-JJ) : forçage > périodes datées > périodes annuelles > saison par défaut. */
export function seasonOn(cal, today) {
  const md = today.slice(5);
  if (cal.mode === "forced" && cal.forced?.season && (!cal.forced.until || today <= cal.forced.until)) return { season: cal.forced.season, reason: "forced" };
  for (const p of cal.periods ?? []) if (p.from.length === 10 && p.from <= today && today <= p.to) return { season: p.season, reason: "dated" };
  for (const p of cal.periods ?? []) {
    if (p.from.length === 5 && (p.from <= p.to ? md >= p.from && md <= p.to : md >= p.from || md <= p.to)) return { season: p.season, reason: "recurring" };
  }
  return { season: cal.default, reason: "default" };
}

export function activeSeason(cal, now = new Date()) {
  return seasonOn(cal, todayIn(cal.timezone, now));
}

/** Identifiants de saison mentionnés par le calendrier (le CMS fournit la liste dans sa config). */
export function seasonIdsOf(cal) {
  return [...new Set([cal.default, ...(cal.periods ?? []).map((p) => p.season), cal.forced?.season].filter(Boolean))];
}

// ——— Variantes ———

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

/** Vide : absent, null, "", [], ou objet dont tous les champs sont vides. `false` et `0` sont des valeurs. */
export function isEmptyValue(v) {
  if (v === undefined || v === null || v === "") return true;
  if (Array.isArray(v)) return v.length === 0;
  if (isObject(v)) return Object.values(v).every(isEmptyValue);
  return false;
}

/** Un champ vide de `over` hérite de `base` ; les objets fusionnent ; une liste renseignée remplace. */
export function mergeInherit(base, over) {
  if (isObject(over) && isObject(base)) {
    const out = { ...base };
    for (const [key, value] of Object.entries(over)) {
      const merged = mergeInherit(base[key], value);
      if (merged === undefined) delete out[key];
      else out[key] = merged;
    }
    return out;
  }
  if (isEmptyValue(over)) return base === undefined ? over : base;
  if (isObject(over) && base === undefined) return mergeInherit({}, over);
  return over;
}

const HIDDEN = Symbol("hidden");

/** `hidden: true` retire un objet, `hiddenFields: [...]` retire des champs ; ces clés réservées disparaissent. */
export function applyHidden(value, isRoot = true) {
  if (Array.isArray(value)) return value.map((item) => applyHidden(item, false)).filter((item) => item !== HIDDEN);
  if (!isObject(value)) return value;
  if (!isRoot && value.hidden === true) return HIDDEN;
  const removed = new Set(Array.isArray(value.hiddenFields) ? value.hiddenFields.filter((v) => typeof v === "string") : []);
  const out = {};
  for (const [key, child] of Object.entries(value)) {
    if (removed.has(key) || (!isRoot && (key === "hidden" || key === "hiddenFields"))) continue;
    const next = applyHidden(child, false);
    if (next !== HIDDEN) out[key] = next;
  }
  return out;
}

/** Saisons disponibles pour un document (clé racine `seasons`, sinon toutes). */
export function availableSeasons(doc, all) {
  return Array.isArray(doc.seasons) ? all.filter((id) => doc.seasons.includes(id)) : all;
}

const commonOf = (doc, ids) => {
  const out = {};
  for (const [key, value] of Object.entries(doc ?? {})) if (key !== "seasons" && !ids.includes(key)) out[key] = value;
  return out;
};
const layerOf = (doc, season) => {
  const layer = season && doc && isObject(doc[season]) ? { ...doc[season] } : {};
  delete layer.independent;
  return layer;
};

/**
 * Contenu d'un document pour une saison. Avec `defaultDoc` (option site.locale_fallback) :
 * saison de la langue → saison de la langue par défaut → commun de la langue → commun de la langue par défaut.
 * Renvoie { data, season, independent }.
 */
export function resolveContent(doc, { season = null, seasonIds, defaultDoc = null }) {
  const active = season && availableSeasons(doc, seasonIds).includes(season) ? season : null;
  let merged = commonOf(defaultDoc, seasonIds);
  merged = mergeInherit(merged, commonOf(doc, seasonIds));
  if (active) {
    merged = mergeInherit(merged, layerOf(defaultDoc, active));
    merged = mergeInherit(merged, layerOf(doc, active));
  }
  const own = active && isObject(doc[active]) ? doc[active] : undefined;
  const fallback = active && defaultDoc && isObject(defaultDoc[active]) ? defaultDoc[active] : undefined;
  return { data: applyHidden(merged), season: active, independent: (own?.independent ?? fallback?.independent) === true };
}

// ——— Adresses et canonical (règles SEO des sites saisonniers) ———

/** Adresse d'une version saisonnière : modèle « /{season}{url} » avec url « /fr/ » → « /hiver/fr/ ». */
export function seasonalPath(template, season, url) {
  const page = url.startsWith("/") ? url : `/${url}`;
  return template.replaceAll("{season}", season).replaceAll("{url}", page).replace(/\/{2,}/g, "/");
}

/**
 * Adresse et canonical d'une page saisonnière. `view` : null = adresse principale, sinon l'id de la saison demandée
 * (adresse « /{season}{url} »). `mainPage` : « season » (défaut, la page principale affiche la saison en cours) ou
 * « neutral » (contenu commun seul). Renvoie { season, path, canonical, indexable }, ou null (saison absente : 404).
 * - adresse d'une saison : canonical vers la page principale, sauf saison « indépendante » (auto-référente) ;
 * - page principale : canonical vers la page de la saison affichée si celle-ci est indépendante, sinon elle-même.
 */
export function seasonalPage(doc, { url, view = null, active = null, seasonIds, defaultDoc = null, independentPath = "/{season}{url}", mainPage = "season" }) {
  const main = url.startsWith("/") ? url : `/${url}`;
  const available = availableSeasons(doc, seasonIds);
  const independent = (season) => resolveContent(doc, { season, seasonIds, defaultDoc }).independent;
  if (view !== null) {
    if (!available.includes(view)) return null;
    const path = seasonalPath(independentPath, view, main);
    const own = independent(view);
    return { season: view, path, canonical: own ? path : main, indexable: own };
  }
  const shown = mainPage === "season" && active && available.includes(active) ? active : null;
  if (shown && independent(shown)) return { season: shown, path: main, canonical: seasonalPath(independentPath, shown, main), indexable: false };
  return { season: shown, path: main, canonical: main, indexable: true };
}

/** Adresses indexées d'une page (sitemap) : la principale si elle est canonique, puis chaque saison indépendante. */
export function indexablePaths(doc, options) {
  const paths = [];
  for (const view of [null, ...availableSeasons(doc, options.seasonIds)]) {
    const page = seasonalPage(doc, { ...options, view });
    if (page?.indexable && !paths.includes(page.path)) paths.push(page.path);
  }
  return paths;
}
