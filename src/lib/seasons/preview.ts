import { seasonalPath } from "./variants";

/**
 * Adresse de l'aperçu d'une saison. Le modèle (`seasons.preview`) contient `{url}` (adresse de la page
 * servie par le CMS), `{season}` et `{locale}` ; par défaut on ajoute `?_season=<id>`.
 * Le service d'aperçu du CMS transmet la requête (chaîne de paramètres comprise) au site : seul un
 * modèle de la forme `{url}?paramètre={season}` est donc honoré ; toute autre forme est ignorée.
 */
export function seasonPreviewSrc(src: string, template: string | undefined, season: string, locale?: string): string {
  const filled = (template ?? "{url}?_season={season}")
    .replaceAll("{url}", src)
    .replaceAll("{season}", encodeURIComponent(season))
    .replaceAll("{locale}", encodeURIComponent(locale ?? ""));
  try {
    const target = new URL(filled, "http://placeholder");
    const original = new URL(src, "http://placeholder");
    // Le modèle ne peut pas changer de page ni de serveur : on garde l'adresse du CMS, on reprend la requête.
    if (target.origin !== original.origin || target.pathname !== original.pathname) return src;
    return `${src.split("?")[0]}${target.search}`;
  } catch {
    return src;
  }
}

/** Adresse (chemin) d'une version saisonnière : « /{season}{url} » avec url = « /fr/ » → « /hiver/fr/ ». */
export const independentPagePath = seasonalPath;
