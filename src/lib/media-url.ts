/** URL du proxy média (contrôle d'accès côté serveur, dépôts privés compris). */
export function mediaUrl(siteSlug: string, repoPath: string, version?: string | null) {
  const encoded = repoPath.split("/").map(encodeURIComponent).join("/");
  return `/api/sites/${siteSlug}/media/${encoded}${version ? `?v=${version.slice(0, 12)}` : ""}`;
}

/** Type MIME selon l'extension (fichiers servis par le proxy). */
export const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  svg: "image/svg+xml",
  pdf: "application/pdf",
};
