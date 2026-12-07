import type { SiteConfig } from "@/lib/config/schema";
import { mediaUrl } from "./media-url";

/** Chemin public d'un média (écrit dans le contenu) → chemin dans le dépôt. */
export function publicToRepo(media: SiteConfig["media"], value: string): string | null {
  if (!media) return null;
  const prefix = media.public_path === "/" ? "/" : `${media.public_path}/`;
  if (!value.startsWith(prefix)) return null;
  try {
    return `${media.dir}/${decodeURIComponent(value.slice(prefix.length).split(/[?#]/)[0]!)}`;
  } catch {
    return null;
  }
}

/** Chemin du dépôt → chemin public écrit dans le contenu. */
export function repoToPublic(media: NonNullable<SiteConfig["media"]>, repoPath: string): string {
  const relative = repoPath.slice(media.dir.length + 1);
  return `${media.public_path === "/" ? "" : media.public_path}/${relative}`;
}

/** URL affichable d'une valeur de champ image (proxy authentifié ou URL absolue). */
export function mediaSrc(siteSlug: string, media: SiteConfig["media"], value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  if (/^https?:\/\//.test(value)) return value;
  const repo = publicToRepo(media, value);
  return repo ? mediaUrl(siteSlug, repo) : null;
}
