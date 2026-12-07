/**
 * Accès au dépôt Git d'un site. Deux implémentations :
 * - LocalStore  : dépôt git local (développement, démo) ;
 * - GitHubStore : API GitHub (Git Trees / Blobs en lecture, Git Data API en écriture).
 *
 * Toujours utilisé à travers GuardedStore, qui vérifie chaque chemin.
 */

export type FileEntry = {
  path: string;
  /** SHA du blob Git (identique en local et sur GitHub). */
  sha: string;
  size: number;
};

export type StoredFile = FileEntry & { bytes: Uint8Array };

export type Author = { name: string; email: string };

export type Change = { path: string; bytes: Uint8Array } | { path: string; delete: true };

export type CommitInput = {
  message: string;
  author: Author;
  changes: Change[];
  /**
   * SHA attendu de chaque fichier modifié (null = le fichier ne doit pas exister).
   * Si le dépôt ne correspond plus, l'écriture échoue avec ConflictError.
   */
  expected: Record<string, string | null>;
};

export type CommitResult = { sha: string; date: string };

export type CommitSummary = {
  sha: string;
  message: string;
  author: Author;
  date: string;
  /** Fichiers modifiés (seulement si demandé avec `withFiles`). */
  files?: string[];
};

export type CommitFile = {
  path: string;
  status: "added" | "modified" | "removed" | "renamed";
  previousPath?: string;
};

export type CommitDetail = Omit<CommitSummary, "files"> & {
  parent: string | null;
  files: CommitFile[];
};

export type LogQuery = { paths?: string[]; limit: number; skip?: number; withFiles?: boolean };

export type DeployState = "pending" | "success" | "failure" | "unknown";

export type DeployStatus = {
  state: DeployState;
  url?: string | null;
  /** Nom du service (Cloudflare Pages, Vercel…). */
  provider?: string;
  updatedAt?: string;
};

export interface ContentStore {
  /** Dernier commit de la branche. */
  head(): Promise<CommitResult>;
  /** Fichiers d'un dossier (récursif), au dernier commit ou à `ref`. */
  list(dir: string, ref?: string): Promise<FileEntry[]>;
  /** Fichier au dernier commit ou à `ref`, null s'il n'existe pas. */
  read(path: string, ref?: string): Promise<StoredFile | null>;
  /** Plusieurs fichiers en une fois (null pour les absents). */
  readMany(paths: string[], ref?: string): Promise<Array<StoredFile | null>>;
  /** Commit atomique de plusieurs fichiers. */
  commit(input: CommitInput): Promise<CommitResult>;
  /** Historique des commits (filtré par chemins), avec les fichiers touchés si `withFiles`. */
  log(query: LogQuery): Promise<CommitSummary[]>;
  /** Détail d'un commit (fichiers modifiés). */
  commitDetail(sha: string): Promise<CommitDetail | null>;
  /** Statut de publication d'un commit (checks / statuses de l'hébergeur). */
  deployStatus(sha: string): Promise<DeployStatus>;
  /** Dernière modification de chaque fichier (date et auteur), en un minimum d'appels. */
  lastChanges?(paths: string[]): Promise<Map<string, LastChange>>;
}

export type LastChange = { date: string; author: string };

export class ConflictError extends Error {
  constructor(
    public readonly paths: string[],
    public readonly headSha?: string,
  ) {
    super(`Conflit : ${paths.join(", ")} a changé entre-temps.`);
    this.name = "ConflictError";
  }
}

export class StoreError extends Error {
  constructor(
    message: string,
    public readonly code: "not_found" | "unavailable" | "invalid" | "too_large" = "unavailable",
  ) {
    super(message);
    this.name = "StoreError";
  }
}
