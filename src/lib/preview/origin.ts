/**
 * Origine de l'aperçu visuel, séparée de celle du CMS quand c'est possible (comme les aperçus
 * Vercel ou Netlify) : la page du site y garde une vraie origine (styles, polices et images
 * chargés partout, même dans les navigateurs intégrés), sans jamais partager les cookies ni
 * l'interface du CMS. Sur cette origine, seul /apercu répond (voir middleware.ts).
 *
 * - PREVIEW_ORIGIN explicite (production : https://apercu.cms.triaina.fr, même serveur) ;
 * - sinon, en local, http://127.0.0.1:<port> pour un CMS sur http://localhost:<port> ;
 * - sinon, la même origine que le CMS : le document est alors isolé en origine opaque.
 *
 * Sans dépendance serveur : utilisé aussi par le middleware.
 */

export function previewOriginFor(appUrl: string, explicit?: string | null): string {
  if (explicit) return new URL(explicit).origin;
  const url = new URL(appUrl);
  if (url.hostname === "localhost") url.hostname = "127.0.0.1";
  return url.origin;
}

const appUrl = () => process.env.APP_URL?.trim() || "http://localhost:3000";

export function previewOrigin(): string {
  return previewOriginFor(appUrl(), process.env.PREVIEW_ORIGIN?.trim());
}

/** L'aperçu a-t-il une origine à lui (et non celle du CMS) ? */
export function hasSeparatePreviewOrigin(): boolean {
  return previewOrigin() !== new URL(appUrl()).origin;
}

/** La requête arrive-t-elle par l'origine d'aperçu (distincte du CMS) ? */
export function isPreviewHost(host: string | null | undefined): boolean {
  return Boolean(host) && hasSeparatePreviewOrigin() && host === new URL(previewOrigin()).host;
}
