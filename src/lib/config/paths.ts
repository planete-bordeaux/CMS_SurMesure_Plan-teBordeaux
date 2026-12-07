import { CONFIG_FILENAME, type ContentEntry, type ContentFormat, type SiteConfig } from "./schema";

/**
 * Chemins des contenus dans le dépôt, et vérification qu'un chemin est bien
 * autorisé par la config. C'est la base du garde-fou (lib/store/guard.ts).
 */

export const EXTENSIONS: Record<ContentFormat, string[]> = {
  json: ["json"],
  yaml: ["yml", "yaml"],
  md: ["md", "markdown"],
};

/** Répertoires jamais accessibles, quel que soit le rôle. */
const FORBIDDEN_PREFIXES = [".git/", ".github/"];

export const SLUG = /^[a-z0-9][a-z0-9._-]*$/i;

/** Vérifie un chemin relatif ; renvoie un message d'erreur en français, ou undefined. */
export function checkRelativePath(path: string): string | undefined {
  if (!path) return "Chemin vide.";
  if (path.includes("\0")) return "Caractère interdit dans le chemin.";
  if (path.includes("\\")) return "Utilisez des « / » dans les chemins, pas des « \\ ».";
  if (path.startsWith("/") || /^[a-z]:/i.test(path)) return "Le chemin doit être relatif à la racine du dépôt (sans « / » au début).";
  const segments = path.split("/");
  if (segments.some((s) => s === ".." || s === ".")) return "Les segments « .. » et « . » sont interdits.";
  if (segments.slice(0, -1).some((s) => s === "") && !path.endsWith("/")) return "Chemin mal formé (« // »).";
  const lower = `${path.toLowerCase()}/`;
  if (lower === ".git/" || lower === ".github/" || FORBIDDEN_PREFIXES.some((p) => lower.startsWith(p))) {
    return "Les dossiers .git et .github sont protégés.";
  }
  return undefined;
}

export function extensionOf(path: string): string | undefined {
  return path.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
}

export function basename(path: string): string {
  return path.split("/").pop() ?? path;
}

export function dirname(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? "" : path.slice(0, index);
}

/** « accueil.json » → « accueil » */
export function stripExtension(name: string): string {
  return name.replace(/\.[a-z0-9]+$/i, "");
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function withLocale(template: string, locale?: string): string {
  if (!template.includes("{locale}")) return template;
  if (!locale) throw new Error("Langue manquante pour un contenu multilingue.");
  return template.replaceAll("{locale}", locale);
}

/** Dossier d'une collection pour une langue. */
export function collectionDir(entry: ContentEntry, locale?: string): string {
  return withLocale(entry.path, entry.localized ? locale : undefined);
}

/** Chemin d'un fichier de contenu (entrée de collection ou fichier unique). */
export function entryFilePath(entry: ContentEntry, opts: { locale?: string; slug?: string } = {}): string {
  if (entry.type === "file") return withLocale(entry.path, entry.localized ? opts.locale : undefined);
  if (!opts.slug || !SLUG.test(opts.slug)) throw new Error("Identifiant d'entrée invalide.");
  return `${collectionDir(entry, opts.locale)}/${opts.slug}.${EXTENSIONS[entry.format][0]}`;
}

export type PathMatch =
  | { kind: "entry"; entry: ContentEntry; locale?: string; slug?: string }
  | { kind: "media"; relative: string }
  | { kind: "config" }
  /** Calendrier des saisons (module « Saisons »). */
  | { kind: "seasons" };

function localePattern(config: SiteConfig) {
  return config.site.locales.length ? `(${config.site.locales.map(escapeRegex).join("|")})` : "()";
}

/** Retrouve à quoi correspond un chemin du dépôt, ou null s'il n'est pas déclaré. */
export function matchPath(config: SiteConfig, path: string): PathMatch | null {
  if (path === CONFIG_FILENAME) return { kind: "config" };
  if (config.seasons && path === config.seasons.file) return { kind: "seasons" };

  for (const entry of config.content) {
    const locales = localePattern(config);
    const exts = EXTENSIONS[entry.format].join("|");
    // On remplace {locale} avant d'échapper le reste du motif.
    const parts = entry.path.split("{locale}").map(escapeRegex);
    const base = parts.join(locales);

    if (entry.type === "file") {
      const match = new RegExp(`^${base}$`).exec(path);
      if (match) return { kind: "entry", entry, locale: entry.localized ? match[1] : undefined };
    } else {
      const match = new RegExp(`^${base}/([^/]+)\\.(${exts})$`, "i").exec(path);
      if (match) {
        const slug = entry.localized ? match[2] : match[1];
        if (slug && SLUG.test(slug)) {
          return { kind: "entry", entry, locale: entry.localized ? match[1] : undefined, slug };
        }
      }
    }
  }

  if (config.media && path.startsWith(`${config.media.dir}/`)) {
    const relative = path.slice(config.media.dir.length + 1);
    const ext = extensionOf(relative);
    if (relative && ext && config.media.accept.includes(ext) && !relative.split("/").some((s) => s.startsWith("."))) {
      return { kind: "media", relative };
    }
  }

  return null;
}

/** Chemin public d'un média (écrit dans le contenu) ↔ chemin dans le dépôt. */
export function mediaPublicPath(config: SiteConfig, repoPath: string): string {
  if (!config.media) throw new Error("Aucun dossier média configuré.");
  const relative = repoPath.slice(config.media.dir.length + 1);
  return `${config.media.public_path === "/" ? "" : config.media.public_path}/${relative}`;
}

export function mediaRepoPath(config: SiteConfig, publicPath: string): string | null {
  if (!config.media) return null;
  const prefix = config.media.public_path === "/" ? "/" : `${config.media.public_path}/`;
  if (!publicPath.startsWith(prefix)) return null;
  const clean = publicPath.slice(prefix.length).split(/[?#]/)[0]!;
  return `${config.media.dir}/${decodeURIComponent(clean)}`;
}
