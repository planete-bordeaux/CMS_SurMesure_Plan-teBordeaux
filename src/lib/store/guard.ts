import { CONFIG_FILENAME, type SiteConfig } from "@/lib/config/schema";
import { checkRelativePath, collectionDir, matchPath, type PathMatch } from "@/lib/config/paths";
import type { CommitInput, ContentStore, FileEntry, LogQuery, StoredFile } from "./types";

/**
 * Garde-fou des chemins.
 *
 * Toute lecture ou écriture passe par ici : le chemin doit être propre
 * (pas de « .. », pas de chemin absolu, pas de .git/ ni .github/) ET déclaré
 * par la config du site (contenu ou dossier média). Le fichier de config
 * lui-même n'est accessible qu'à l'agence (owner / admin).
 */

export class PathForbiddenError extends Error {
  constructor(
    public readonly path: string,
    reason: string,
  ) {
    super(`Chemin refusé « ${path} » : ${reason}`);
    this.name = "PathForbiddenError";
  }
}

export type GuardOptions = {
  /** Autorise l'accès à triaina.config.yml (agence uniquement). */
  allowConfig: boolean;
};

export function assertPathAllowed(config: SiteConfig, path: string, options: GuardOptions): PathMatch {
  if (typeof path !== "string") throw new PathForbiddenError(String(path), "chemin invalide.");
  const problem = checkRelativePath(path);
  if (problem) throw new PathForbiddenError(path, problem);
  const match = matchPath(config, path);
  if (!match) throw new PathForbiddenError(path, "ce fichier n'est pas déclaré dans la configuration du site.");
  if (match.kind === "config" && !options.allowConfig) {
    throw new PathForbiddenError(path, "la configuration est réservée à l'agence.");
  }
  return match;
}

/** Dossiers listables : dossiers des collections (par langue) et dossier des médias. */
function allowedDirs(config: SiteConfig): string[] {
  const dirs: string[] = [];
  for (const entry of config.content) {
    if (entry.type !== "collection") continue;
    if (entry.localized) for (const locale of config.site.locales) dirs.push(collectionDir(entry, locale));
    else dirs.push(collectionDir(entry));
  }
  if (config.media) dirs.push(config.media.dir);
  return dirs;
}

export function assertDirAllowed(config: SiteConfig, dir: string) {
  const clean = dir.replace(/\/+$/, "");
  const problem = checkRelativePath(clean);
  if (problem) throw new PathForbiddenError(dir, problem);
  const ok = allowedDirs(config).some((allowed) => clean === allowed || clean.startsWith(`${allowed}/`));
  if (!ok) throw new PathForbiddenError(dir, "ce dossier n'est pas déclaré dans la configuration du site.");
}

/** Enveloppe un ContentStore : aucun accès ne contourne le garde-fou. */
export class GuardedStore {
  constructor(
    private readonly inner: ContentStore,
    public readonly config: SiteConfig,
    private readonly options: GuardOptions,
  ) {}

  async head() {
    return this.inner.head();
  }

  match(path: string): PathMatch {
    return assertPathAllowed(this.config, path, this.options);
  }

  async list(dir: string, ref?: string): Promise<FileEntry[]> {
    assertDirAllowed(this.config, dir);
    const files = await this.inner.list(dir, ref);
    // On ne renvoie que les fichiers déclarés (ex. pas de .DS_Store ni de sous-dossiers exotiques).
    return files.filter((file) => {
      try {
        assertPathAllowed(this.config, file.path, this.options);
        return true;
      } catch {
        return false;
      }
    });
  }

  async read(path: string, ref?: string): Promise<StoredFile | null> {
    this.match(path);
    return this.inner.read(path, ref);
  }

  /**
   * Lecture seule du site généré (aperçu visuel) : uniquement sous preview.dir,
   * jamais un fichier caché ni la config. Aucune écriture possible par ce biais.
   */
  async readPreview(path: string, ref?: string): Promise<StoredFile | null> {
    const dir = this.config.preview?.dir;
    const problem = checkRelativePath(path);
    if (problem) throw new PathForbiddenError(path, problem);
    if (!dir || !path.startsWith(`${dir}/`)) throw new PathForbiddenError(path, "ce fichier n'est pas dans le dossier du site généré.");
    if (path === CONFIG_FILENAME || path.split("/").some((segment) => segment.startsWith("."))) {
      throw new PathForbiddenError(path, "fichier protégé.");
    }
    return this.inner.read(path, ref);
  }

  async readMany(paths: string[], ref?: string) {
    paths.forEach((p) => this.match(p));
    return this.inner.readMany(paths, ref);
  }

  async commit(input: CommitInput) {
    for (const change of input.changes) this.match(change.path);
    for (const path of Object.keys(input.expected)) this.match(path);
    return this.inner.commit(input);
  }

  async log(query: LogQuery) {
    // Chaque chemin doit être un fichier déclaré ou un dossier de collection / médias.
    query.paths?.forEach((p) => {
      try {
        this.match(p);
      } catch {
        assertDirAllowed(this.config, p);
      }
    });
    const commits = await this.inner.log(query);
    // On ne révèle que les fichiers déclarés dans la config.
    return commits.map((c) =>
      c.files ? { ...c, files: c.files.filter((f) => matchPath(this.config, f)?.kind !== undefined && matchPath(this.config, f)?.kind !== "config") } : c,
    );
  }

  async commitDetail(sha: string) {
    if (!/^[0-9a-f]{7,40}$/i.test(sha)) throw new PathForbiddenError(sha, "identifiant de version invalide.");
    return this.inner.commitDetail(sha);
  }

  async deployStatus(sha: string) {
    return this.inner.deployStatus(sha);
  }

  async lastChanges(paths: string[]) {
    paths.forEach((p) => this.match(p));
    return this.inner.lastChanges ? this.inner.lastChanges(paths) : new Map();
  }

  /** Accès brut au fichier de config (lecture seule, pour charger le schéma). */
  static readConfig(inner: ContentStore, ref?: string) {
    return inner.read(CONFIG_FILENAME, ref);
  }
}
