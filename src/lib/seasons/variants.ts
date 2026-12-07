/**
 * Variantes saisonnières et héritage entre langues — MODULE DE RÉFÉRENCE, sans dépendance.
 *
 * Convention (voir README › « Rendre un site saisonnier ») :
 * - chaque saison est une clé à la racine du document (son id), qui reprend la structure du contenu commun ;
 * - un champ VIDE hérite : absent, null, "", [], ou objet dont tous les champs sont vides ;
 * - les objets fusionnent récursivement ; une liste renseignée remplace entièrement la liste commune ;
 * - `hidden: true` masque un objet, `hiddenFields: [...]` retire des champs d'un objet (pendant la saison) ;
 * - `independent: true` (racine de la saison) : la page saisonnière est indexée pour elle-même ;
 * - `seasons: ["hiver"]` (racine du document) restreint les saisons du document.
 * Ordre de résolution avec l'héritage de langue : saison de la langue → saison de la langue par
 * défaut → commun de la langue → commun de la langue par défaut.
 */

export type Data = Record<string, unknown>;

export const isObject = (value: unknown): value is Data => typeof value === "object" && value !== null && !Array.isArray(value);

/** Vide : absent, null, "", [], ou objet dont tous les champs sont vides. `false` et `0` sont des valeurs. */
export function isEmptyValue(value: unknown): boolean {
  if (value === undefined || value === null || value === "") return true;
  if (Array.isArray(value)) return value.length === 0;
  if (isObject(value)) return Object.values(value).every(isEmptyValue);
  return false;
}

/** Fusionne `over` sur `base` : un champ vide de `over` hérite de `base` (listes : remplacement complet). */
export function mergeInherit(base: unknown, over: unknown): unknown {
  if (isObject(over) && isObject(base)) {
    const out: Data = { ...base };
    for (const [key, value] of Object.entries(over)) {
      const merged = mergeInherit(base[key], value);
      if (merged === undefined) delete out[key];
      else out[key] = merged;
    }
    return out;
  }
  // Vide : on hérite (sans base, la valeur vide est conservée pour ne pas perdre la clé).
  if (isEmptyValue(over)) return base === undefined ? over : base;
  if (isObject(over) && base === undefined) return mergeInherit({}, over);
  return over;
}

const HIDDEN = Symbol("hidden");

/** Applique `hidden` (objet retiré) et `hiddenFields` (champs retirés), puis supprime ces clés réservées. */
export function applyHidden(value: unknown, isRoot = true): unknown {
  if (Array.isArray(value)) return value.map((item) => applyHidden(item, false)).filter((item) => item !== HIDDEN);
  if (!isObject(value)) return value;
  if (!isRoot && value.hidden === true) return HIDDEN;
  const removed = new Set(Array.isArray(value.hiddenFields) ? value.hiddenFields.filter((v): v is string => typeof v === "string") : []);
  const out: Data = {};
  for (const [key, child] of Object.entries(value)) {
    if (removed.has(key) || (!isRoot && (key === "hidden" || key === "hiddenFields"))) continue;
    const next = applyHidden(child, false);
    if (next !== HIDDEN) out[key] = next;
  }
  return out;
}

/** Saisons disponibles pour un document (clé racine `seasons`, sinon toutes celles du site). */
export function availableSeasons(doc: Data, all: string[]): string[] {
  const restriction = doc.seasons;
  if (!Array.isArray(restriction)) return all;
  return all.filter((id) => restriction.includes(id));
}

/** Contenu commun d'un document : sans les couches saisonnières ni la restriction `seasons`. */
export function commonOf(doc: Data | null | undefined, seasonIds: string[]): Data {
  if (!doc) return {};
  const out: Data = {};
  for (const [key, value] of Object.entries(doc)) if (key !== "seasons" && !seasonIds.includes(key)) out[key] = value;
  return out;
}

/** Couche d'une saison sans ses clés de méta (`independent`). */
function seasonLayer(doc: Data | null | undefined, season: string | null): Data {
  const layer = season && doc && isObject(doc[season]) ? (doc[season] as Data) : {};
  const rest = { ...layer };
  delete rest.independent;
  return rest;
}

export type Resolved = { data: Data; season: string | null; independent: boolean };

/**
 * Contenu d'un document pour une saison (et une langue avec repli sur la langue par défaut).
 * `season` null : contenu commun seul. Une saison exclue par la clé `seasons` du document est ignorée.
 */
export function resolveContent(doc: Data, options: { season?: string | null; seasonIds: string[]; defaultDoc?: Data | null }): Resolved {
  const { seasonIds, defaultDoc } = options;
  const season = options.season && availableSeasons(doc, seasonIds).includes(options.season) ? options.season : null;
  let merged: unknown = commonOf(defaultDoc, seasonIds);
  merged = mergeInherit(merged, commonOf(doc, seasonIds));
  if (season) {
    merged = mergeInherit(merged, seasonLayer(defaultDoc, season));
    merged = mergeInherit(merged, seasonLayer(doc, season));
  }
  const own = season && isObject(doc[season]) ? (doc[season] as Data) : undefined;
  const fallback = season && defaultDoc && isObject(defaultDoc[season]) ? (defaultDoc[season] as Data) : undefined;
  return {
    data: applyHidden(merged) as Data,
    season,
    independent: (own?.independent ?? fallback?.independent) === true,
  };
}

// ——— Adresses et canonical (règles SEO des sites saisonniers) ———

/** Ce que l'adresse principale d'une page affiche : la saison en cours (défaut) ou le contenu commun seul. */
export type MainPage = "season" | "neutral";

/** Adresse d'une version saisonnière : modèle « /{season}{url} » avec url « /fr/ » → « /hiver/fr/ ». */
export function seasonalPath(template: string, season: string, url: string): string {
  const page = url.startsWith("/") ? url : `/${url}`;
  return template.replaceAll("{season}", season).replaceAll("{url}", page).replace(/\/{2,}/g, "/");
}

export type SeasonalView = {
  /** Saison dont le contenu s'affiche à cette adresse (null : contenu commun seul). */
  season: string | null;
  /** Chemin de cette adresse. */
  path: string;
  /** Chemin canonique de cette adresse. */
  canonical: string;
  /** Canonical auto-référente : l'adresse est indexée pour elle-même (sitemap, hreflang). */
  indexable: boolean;
};

export type SeasonalPageOptions = {
  /** Champ « url » de la page (adresse principale, sans saison). */
  url: string;
  /** null : adresse principale ; sinon l'id de la saison demandée (adresse « /{season}{url} »). */
  view?: string | null;
  /** Saison en cours (calendrier). */
  active?: string | null;
  seasonIds: string[];
  defaultDoc?: Data | null;
  /** seasons.independent_path (défaut « /{season}{url} »). */
  independentPath?: string;
  mainPage?: MainPage;
};

/**
 * Adresse et canonical d'une page saisonnière :
 * - chaque saison a sa propre adresse (« /{season}{url} »), faite pour les visiteurs : sa canonical renvoie vers la
 *   page principale, sauf si la saison est « indépendante » (contenu retravaillé) : canonical auto-référente ;
 * - la page principale affiche la saison en cours (`mainPage` « season », défaut) ou le contenu commun (« neutral »).
 *   Si elle affiche une saison indépendante, son contenu est celui de la page saisonnière : sa canonical renvoie vers
 *   elle (pas de contenu dupliqué) ; sinon canonical auto-référente.
 * Renvoie null si la saison demandée n'existe pas pour ce document (réponse 404 côté site).
 */
export function seasonalPage(doc: Data, options: SeasonalPageOptions): SeasonalView | null {
  const { url, view = null, active = null, seasonIds, defaultDoc = null, independentPath = "/{season}{url}", mainPage = "season" } = options;
  const main = url.startsWith("/") ? url : `/${url}`;
  const available = availableSeasons(doc, seasonIds);
  const independent = (season: string) => resolveContent(doc, { season, seasonIds, defaultDoc }).independent;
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
export function indexablePaths(doc: Data, options: Omit<SeasonalPageOptions, "view">): string[] {
  const paths: string[] = [];
  for (const view of [null, ...availableSeasons(doc, options.seasonIds)]) {
    const page = seasonalPage(doc, { ...options, view });
    if (page?.indexable && !paths.includes(page.path)) paths.push(page.path);
  }
  return paths;
}

// ——— Aide à l'édition : d'où vient une valeur héritée ? ———

export type Layer = { id: string; data: unknown };

/** Première couche (de la plus prioritaire à la moins prioritaire) qui porte une valeur non vide à `path`. */
export function inheritedFrom(layers: Layer[], path: Array<string | number>): { layer: Layer; value: unknown } | null {
  for (const layer of layers) {
    let node: unknown = layer.data;
    for (const key of path) node = typeof node === "object" && node !== null ? (node as Record<string | number, unknown>)[key] : undefined;
    if (!isEmptyValue(node)) return { layer, value: node };
  }
  return null;
}

/** Nombre de champs renseignés dans une couche (pastille de la barre de saison). */
export function countLeaves(value: unknown): number {
  if (isEmptyValue(value)) return 0;
  if (isObject(value)) {
    return Object.entries(value).reduce((total, [key, child]) => total + (key === "hiddenFields" || key === "independent" ? (isEmptyValue(child) ? 0 : 1) : countLeaves(child)), 0);
  }
  return 1;
}
