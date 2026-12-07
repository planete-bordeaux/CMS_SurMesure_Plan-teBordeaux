import "server-only";
import { collectionDir, basename, stripExtension } from "@/lib/config/paths";
import type { ContentEntry, SiteConfig } from "@/lib/config/schema";
import { decodeText, parseContent, type Data } from "@/lib/content/document";
import { diffDocuments, displayValue, type FieldChange } from "@/lib/content/diff";
import type { CommitSummary } from "@/lib/store/types";
import { ConflictError } from "@/lib/store/types";
import { formatDate, t } from "@/lib/i18n";
import { calendarFields, expandSeasonFields } from "@/lib/seasons/fields";
import { availableSeasons } from "@/lib/seasons/variants";
import { entryHref } from "@/lib/routes";
import { humanize } from "@/lib/config/parse";
import { requireSiteAccess, type Actor } from "../access";
import { openSite, type OpenedSite } from "../site-store";
import { recordAudit } from "../audit";
import { AppError, notFound } from "../errors";
import { commitMessage, documentLabel, touchSiteHead } from "./content";

/**
 * Historique : timeline des commits, différences lisibles champ par champ,
 * restauration d'une version (qui crée un nouveau commit).
 */

/** Chemins suivis par l'historique : contenus déclarés et médias. */
function trackedPaths(config: SiteConfig): string[] {
  const paths = new Set<string>();
  for (const entry of config.content) {
    const locales = entry.localized ? config.site.locales : [undefined];
    for (const locale of locales) {
      paths.add(entry.type === "collection" ? collectionDir(entry, locale) : entry.localized ? entry.path.replaceAll("{locale}", locale!) : entry.path);
    }
  }
  if (config.media) paths.add(config.media.dir);
  if (config.seasons) paths.add(config.seasons.file);
  return [...paths];
}

export async function fileHistory(actor: Actor, siteSlug: string, path: string, limit = 20): Promise<CommitSummary[]> {
  const access = await requireSiteAccess(actor, siteSlug);
  const opened = await openSite(access);
  return opened.store.log({ paths: [path], limit });
}

export async function siteHistory(actor: Actor, siteSlug: string, { limit = 30, skip = 0 }: { limit?: number; skip?: number } = {}) {
  const access = await requireSiteAccess(actor, siteSlug);
  const opened = await openSite(access);
  const commits = await opened.store.log({ paths: trackedPaths(opened.config), limit: limit + 1, skip, withFiles: true });
  return {
    commits: commits.slice(0, limit).map((c) => ({ ...c, files: (c.files ?? []).map((f) => describePath(opened, f)) })),
    hasMore: commits.length > limit,
  };
}

export type DescribedPath = { path: string; label: string; entryLabel: string; kind: "entry" | "media" | "seasons" | "other"; locale?: string; href?: string };

function describePath(opened: OpenedSite, path: string): DescribedPath {
  try {
    const match = opened.store.match(path);
    if (match.kind === "entry") {
      const label = match.entry.type === "file" ? match.entry.label : humanize(match.slug ?? path);
      return {
        path,
        label,
        entryLabel: match.entry.label,
        kind: "entry",
        locale: match.locale,
        href: entryHref(opened.access.site.slug, match.entry, { locale: match.locale, slug: match.slug }),
      };
    }
    if (match.kind === "media") return { path, label: basename(path), entryLabel: "Médias", kind: "media" };
    if (match.kind === "seasons") return { path, label: t("seasons.title"), entryLabel: "", kind: "seasons", href: `/sites/${opened.access.site.slug}/saisons` };
  } catch {}
  return { path, label: basename(path), entryLabel: "", kind: "other" };
}

export type FileDiff = {
  file: DescribedPath & { status: "added" | "modified" | "removed" | "renamed" };
  /** Libellé du document (après, ou avant s'il a été supprimé). */
  title: string;
  changes: Array<Omit<FieldChange, "field"> & { fieldType: string; beforeText: string; afterText: string }>;
  otherChanges: boolean;
  /** Restaurable : fichier présent dans ce commit et différent de la version actuelle. */
  restorable: boolean;
  /** La version de ce commit est la version actuelle du fichier. */
  isCurrent: boolean;
  /** On peut revenir à la version d'avant ce commit (annuler la modification). */
  undoable: boolean;
};

function parseSafe(bytes: Uint8Array | undefined, entry: ContentEntry): Data | null {
  if (!bytes) return null;
  try {
    return parseContent(decodeText(bytes), entry.format).data;
  } catch {
    return null;
  }
}

export async function commitDiff(actor: Actor, siteSlug: string, sha: string, onlyPath?: string) {
  const access = await requireSiteAccess(actor, siteSlug);
  const opened = await openSite(access);
  const detail = await opened.store.commitDetail(sha);
  if (!detail) throw notFound("Cette version");

  const files = detail.files
    .map((f) => ({ ...f, described: describePath(opened, f.path) }))
    .filter((f) => f.described.kind !== "other" && (!onlyPath || f.path === onlyPath));

  const diffs: FileDiff[] = [];
  for (const file of files) {
    if (file.described.kind === "media") {
      diffs.push({
        file: { ...file.described, status: file.status },
        title: file.described.label,
        changes: [],
        otherChanges: false,
        restorable: false,
        isCurrent: false,
        undoable: false,
      });
      continue;
    }
    const match = opened.store.match(file.path);
    if (match.kind === "seasons" && opened.config.seasons) {
      const [before, after, current] = await Promise.all([
        detail.parent && file.status !== "added" ? opened.store.read(file.path, detail.parent) : null,
        file.status !== "removed" ? opened.store.read(file.path, sha) : null,
        opened.store.read(file.path),
      ]);
      const seasonFields = calendarFields(opened.config.seasons);
      const parse = (bytes?: Uint8Array) => {
        try {
          return bytes ? (JSON.parse(decodeText(bytes)) as Data) : null;
        } catch {
          return null;
        }
      };
      const { changes, otherChanges } = diffDocuments(parse(before?.bytes), parse(after?.bytes), seasonFields);
      diffs.push({
        file: { ...file.described, status: file.status },
        title: t("seasons.title"),
        changes: changes.map(({ field, ...change }) => ({ ...change, fieldType: field.type, beforeText: displayValue(field, change.before), afterText: displayValue(field, change.after) })),
        otherChanges,
        restorable: Boolean(after) && after?.sha !== current?.sha,
        isCurrent: Boolean(after) && after?.sha === current?.sha,
        undoable: Boolean(before) && before?.sha !== current?.sha && !file.previousPath,
      });
      continue;
    }
    if (match.kind !== "entry") continue;
    const [before, after, current] = await Promise.all([
      detail.parent && file.status !== "added" ? opened.store.read(file.previousPath ?? file.path, detail.parent) : null,
      file.status !== "removed" ? opened.store.read(file.path, sha) : null,
      opened.store.read(file.path),
    ]);
    const beforeData = parseSafe(before?.bytes, match.entry);
    const afterData = parseSafe(after?.bytes, match.entry);
    // Contenu saisonnier : les couches de chaque saison sont nommées dans le diff (« Été › En-tête › Photo »).
    const seasons = opened.config.seasons;
    const entryFields =
      match.entry.seasonal && seasons ? expandSeasonFields(match.entry.fields, seasons, availableSeasons(afterData ?? beforeData ?? {}, seasons.list.map((s) => s.id))) : match.entry.fields;
    const { changes, otherChanges } = diffDocuments(beforeData, afterData, entryFields);
    diffs.push({
      file: { ...file.described, status: file.status },
      title: documentLabel(match.entry, afterData ?? beforeData, match.slug),
      changes: changes.map(({ field, ...change }) => ({
        ...change,
        fieldType: field.type,
        beforeText: displayValue(field, change.before),
        afterText: displayValue(field, change.after),
      })),
      otherChanges,
      restorable: Boolean(after) && after?.sha !== current?.sha,
      isCurrent: Boolean(after) && after?.sha === current?.sha,
      undoable: Boolean(before) && before?.sha !== current?.sha && !file.previousPath,
    });
  }

  return {
    commit: { sha: detail.sha, parent: detail.parent, message: detail.message, author: detail.author, date: detail.date },
    parentDate: detail.parent ? ((await opened.store.commitDetail(detail.parent))?.date ?? null) : null,
    diffs,
    canRestore: access.role !== "viewer",
  };
}

/** Restaure un fichier tel qu'il était à un commit donné (nouveau commit, jamais de réécriture d'historique). */
export async function restoreVersion(actor: Actor, siteSlug: string, input: { sha: string; path: string }, ip?: string | null) {
  const access = await requireSiteAccess(actor, siteSlug, "history:restore");
  const opened = await openSite(access);
  const match = opened.store.match(input.path);
  if (match.kind === "seasons") return restoreCalendar(access, opened, input, actor, ip);
  if (match.kind !== "entry") throw new AppError("Seuls les contenus peuvent être restaurés.");

  const [old, current, detail] = await Promise.all([
    opened.store.read(input.path, input.sha),
    opened.store.read(input.path),
    opened.store.commitDetail(input.sha),
  ]);
  if (!old || !detail) throw new AppError("Ce fichier n'existait pas dans cette version.");
  if (current?.sha === old.sha) throw new AppError("Le contenu actuel est déjà identique à cette version.");

  const label = documentLabel(match.entry, parseSafe(old.bytes, match.entry), match.slug ?? stripExtension(basename(input.path)));
  const message = `${commitMessage("Restauration", match.entry, label, match.locale)} — version du ${formatDate(detail.date)}`;
  try {
    const commit = await opened.store.commit({
      message,
      author: { name: actor.name || actor.email, email: actor.email },
      changes: [{ path: input.path, bytes: old.bytes }],
      expected: { [input.path]: current?.sha ?? null },
    });
    await touchSiteHead(access.site.id, commit, actor, message);
    await recordAudit({
      actor,
      organizationId: access.site.organizationId,
      siteId: access.site.id,
      action: "content.restore",
      target: input.path,
      commitSha: commit.sha,
      meta: { from: input.sha },
      ip,
    });
    return { commitSha: commit.sha, href: entryHref(siteSlug, match.entry, { locale: match.locale, slug: match.slug }) };
  } catch (error) {
    if (error instanceof ConflictError) throw new AppError("Le fichier vient d'être modifié. Réessayez.", "conflict");
    throw error;
  }
}

/** Restaure le calendrier des saisons à une version précédente (nouveau commit). */
async function restoreCalendar(
  access: Awaited<ReturnType<typeof requireSiteAccess>>,
  opened: OpenedSite,
  input: { sha: string; path: string },
  actor: Actor,
  ip?: string | null,
) {
  const [old, current, detail] = await Promise.all([opened.store.read(input.path, input.sha), opened.store.read(input.path), opened.store.commitDetail(input.sha)]);
  if (!old || !detail) throw new AppError("Ce fichier n'existait pas dans cette version.");
  if (current?.sha === old.sha) throw new AppError("Le contenu actuel est déjà identique à cette version.");
  const message = `Restauration : ${t("seasons.title")} — version du ${formatDate(detail.date)}`;
  try {
    const commit = await opened.store.commit({
      message,
      author: { name: actor.name || actor.email, email: actor.email },
      changes: [{ path: input.path, bytes: old.bytes }],
      expected: { [input.path]: current?.sha ?? null },
    });
    await touchSiteHead(access.site.id, commit, actor, message);
    await recordAudit({ actor, organizationId: access.site.organizationId, siteId: access.site.id, action: "seasons.update", target: input.path, commitSha: commit.sha, meta: { restoredFrom: input.sha }, ip });
    return { commitSha: commit.sha, href: `/sites/${access.site.slug}/saisons` };
  } catch (error) {
    if (error instanceof ConflictError) throw new AppError("Le fichier vient d'être modifié. Réessayez.", "conflict");
    throw error;
  }
}
