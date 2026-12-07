import "server-only";
import { eq } from "drizzle-orm";
import { stringify as stringifyYaml } from "yaml";
import type { ContentEntry, Field, SiteConfig } from "@/lib/config/schema";
import { collectionDir, entryFilePath, EXTENSIONS, stripExtension, basename, type PathMatch } from "@/lib/config/paths";
import { decodeText, encodeText, parseContent, serializeContent, MARKDOWN_BODY, type Data } from "@/lib/content/document";
import { computeOperations, deepEqual, emptyValue, isPlainObject, projectValues, stripInternal, type Values } from "@/lib/content/values";
import {
  buildPromotedItem,
  isPromoted,
  promoteApplies,
  promoteKey,
  promoteListField,
  promoteTarget,
  withPromoted,
  withoutPromoted,
  type PromoteContext,
} from "@/lib/content/promote";
import { entryHref } from "@/lib/routes";
import { validateValues, type ValidationErrors } from "@/lib/content/validate";
import { slugify, stripTags } from "@/lib/content/text";
import { sanitizeRichText } from "@/lib/security/sanitize-html";
import { sanitizeMarkdown } from "@/lib/security/sanitize-markdown";
import { gitBlobSha } from "@/lib/store/blob-sha";
import { ConflictError, type LastChange } from "@/lib/store/types";
import { expandSeasonFields } from "@/lib/seasons/fields";
import { availableSeasons } from "@/lib/seasons/variants";
import { db } from "@/lib/db/client";
import { site as siteTable } from "@/lib/db/schema";
import { can } from "@/lib/security/permissions";
import { requireSiteAccess, type Actor } from "../access";
import { openSite, type OpenedSite } from "../site-store";
import { recordAudit } from "../audit";
import { AppError, forbidden, notFound } from "../errors";

/**
 * Service de contenu : lecture, enregistrement (avec conflits), création, suppression.
 * Chaque fonction vérifie elle-même les droits (jamais seulement l'interface).
 */

export type EntryRow = {
  path: string;
  slug: string;
  locale?: string;
  sha: string;
  label: string;
  columns: Record<string, string | number | boolean | null>;
  sortValue: string | number | null;
  updatedAt?: string;
  updatedBy?: string;
  error?: string;
};

function valueAtPath(data: unknown, dotted: string): unknown {
  return dotted.split(".").reduce<unknown>((acc, key) => (isPlainObject(acc) ? acc[key] : undefined), data);
}

function fieldAtPath(fields: Field[], dotted: string): Field | undefined {
  let current: Field[] | undefined = fields;
  let found: Field | undefined;
  for (const part of dotted.split(".")) {
    found = current?.find((f) => f.name === part);
    current = found?.type === "object" ? found.fields : undefined;
  }
  return found;
}

function displayCell(field: Field | undefined, value: unknown): string | number | boolean | null {
  if (value === undefined || value === null) return null;
  if (field?.type === "richtext" && typeof value === "string") return stripTags(value);
  if (field?.type === "select") return field.options.find((o) => o.value === value)?.label ?? String(value);
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  return null;
}

export function documentLabel(entry: ContentEntry, data: Data | null, slug?: string): string {
  if (entry.type === "file") return entry.label;
  const raw = entry.label_field && data ? valueAtPath(data, entry.label_field) : undefined;
  const label = typeof raw === "string" ? stripTags(raw) : raw !== undefined && raw !== null ? String(raw) : "";
  return label || slug || entry.label;
}

export function commitMessage(action: string, entry: ContentEntry, label: string, locale?: string) {
  const suffix = locale ? ` (${locale})` : "";
  return entry.type === "file" ? `${action} : ${entry.label}${suffix}` : `${action} : ${entry.label} › ${label}${suffix}`;
}

export function authorOf(actor: Actor) {
  return { name: actor.name || actor.email.split("@")[0]!, email: actor.email };
}

/** Nettoyage des valeurs écrites (appliqué uniquement aux champs modifiés). */
function cleanValue(field: Field, value: unknown): unknown {
  if (field.type === "richtext" && typeof value === "string") {
    if (field.format === "markdown") {
      // Markdown : analyse du texte (lexer), seules les parties dangereuses sont réécrites.
      const clean = sanitizeMarkdown(value);
      if (clean === null) throw new AppError(`« ${field.label} » contient un lien ou du code non autorisé. Retirez-le puis enregistrez de nouveau.`);
      return clean;
    }
    return sanitizeRichText(value);
  }
  if (typeof value === "string" && field.type !== "text") return value.replace(/\r\n/g, "\n");
  return value;
}

export async function touchSiteHead(siteId: string, commit: { sha: string; date: string }, actor: Actor, message: string) {
  await db
    .update(siteTable)
    .set({
      headSha: commit.sha,
      headAt: new Date(commit.date),
      headAuthor: actor.name || actor.email,
      headMessage: message.split("\n")[0]!,
      deployState: "pending",
    })
    .where(eq(siteTable.id, siteId));
}

async function open(actor: Actor, siteSlug: string, permission: "site:read" | "content:write" = "site:read") {
  const access = await requireSiteAccess(actor, siteSlug, permission);
  return openSite(access);
}

function entryByName(config: SiteConfig, name: string) {
  const entry = config.content.find((e) => e.name === name);
  if (!entry) throw notFound("Ce contenu");
  return entry;
}

function contentMatch(opened: OpenedSite, path: string): Extract<PathMatch, { kind: "entry" }> {
  const match = opened.store.match(path);
  if (match.kind !== "entry") throw notFound("Ce contenu");
  return match;
}

// ——— Lecture ———

export async function listCollection(actor: Actor, siteSlug: string, entryName: string) {
  const opened = await open(actor, siteSlug);
  const entry = entryByName(opened.config, entryName);
  if (entry.type !== "collection") throw notFound("Cette collection");

  const locales = entry.localized ? opened.config.site.locales : [undefined];
  const files = (
    await Promise.all(
      locales.map(async (locale) =>
        (await opened.store.list(collectionDir(entry, locale))).map((file) => ({ ...file, locale })),
      ),
    )
  ).flat();

  const [contents, lastChange] = await Promise.all([
    opened.store.readMany(files.map((f) => f.path)),
    // Dernière modification de chaque fichier (GraphQL sur GitHub, git log en local).
    opened.store.lastChanges(files.map((f) => f.path)).catch(() => new Map<string, LastChange>()),
  ]);

  const rows: EntryRow[] = files.map((file, i) => {
    const slug = stripExtension(basename(file.path));
    const last = lastChange.get(file.path);
    const base = { path: file.path, slug, locale: file.locale, sha: file.sha, updatedAt: last?.date, updatedBy: last?.author };
    try {
      const data = parseContent(decodeText(contents[i]!.bytes), entry.format).data;
      const columns: EntryRow["columns"] = {};
      for (const column of entry.view.columns) columns[column] = displayCell(fieldAtPath(entry.fields, column), valueAtPath(data, column));
      const sortRaw = entry.view.sort ? valueAtPath(data, entry.view.sort) : undefined;
      return {
        ...base,
        label: documentLabel(entry, data, slug),
        columns,
        sortValue: typeof sortRaw === "number" || typeof sortRaw === "string" ? sortRaw : null,
      };
    } catch (error) {
      return { ...base, label: slug, columns: {}, sortValue: null, error: (error as Error).message };
    }
  });

  return {
    entry,
    rows,
    locales: entry.localized ? opened.config.site.locales : [],
    canWrite: can(opened.access.role, "content:write"),
  };
}

/**
 * Champs d'un document : ceux de la config, plus (contenu saisonnier) une couche éparse par saison
 * disponible pour ce document. Sans module Saisons, exactement `entry.fields`.
 */
export function entryFields(config: SiteConfig, entry: ContentEntry, data?: Data | null): Field[] {
  if (!entry.seasonal || !config.seasons) return entry.fields;
  return expandSeasonFields(entry.fields, config.seasons, availableSeasons(data ?? {}, config.seasons.list.map((s) => s.id)));
}

export type DocumentPayload = {
  path: string;
  entryName: string;
  locale?: string;
  slug?: string;
  label: string;
  sha: string | null;
  values: Values;
  /** Saisons éditables de ce document (contenu saisonnier seulement). */
  seasonIds?: string[];
  /** Langue par défaut affichée à la place d'un champ vide (site.locale_fallback) : ses valeurs, couches comprises. */
  fallback?: { locale: string; values: Values } | null;
  exists: boolean;
  canWrite: boolean;
  /**
   * Traductions : même identifiant dans les autres langues, ou page déclarée comme traduction
   * par le site (hreflang) — dans ce cas `href` mène directement à son écran d'édition.
   */
  translations: Array<{ locale: string; path: string; exists: boolean; href?: string }>;
  /** Boutons « Mettre en avant » (clé promote) : la carte du document est-elle déjà dans la liste ? */
  promotions?: PromotionState[];
};

export type PromotionState = {
  /** Position dans `entry.promote` (identifiant transmis à promoteDocument). */
  index: number;
  label: string;
  present: boolean;
  /** Écran d'édition du fichier cible. */
  href: string;
  /** Raison pour laquelle le bouton est inutilisable (fichier ou liste introuvable). */
  problem?: string;
};

export async function getDocument(actor: Actor, siteSlug: string, path: string): Promise<DocumentPayload> {
  const opened = await open(actor, siteSlug);
  const match = contentMatch(opened, path);
  const file = await opened.store.read(path);
  if (!file && match.entry.type === "collection") throw notFound("Ce contenu");
  const data = file ? parseContent(decodeText(file.bytes), match.entry.format).data : {};

  const translations: DocumentPayload["translations"] = [];
  if (match.entry.localized) {
    const paths = opened.config.site.locales.map((locale) => ({
      locale,
      path: entryFilePath(match.entry, { locale, slug: match.slug }),
    }));
    // Existence seulement : on lit l'arbre, pas le contenu des fichiers.
    const existing = new Set<string>();
    if (match.entry.type === "collection") {
      for (const locale of opened.config.site.locales) {
        for (const file of await opened.store.list(collectionDir(match.entry, locale)).catch(() => [])) existing.add(file.path);
      }
    } else {
      const found = await opened.store.readMany(paths.map((p) => p.path));
      paths.forEach((p, i) => found[i] && existing.add(p.path));
    }
    paths.forEach((p) => translations.push({ ...p, exists: existing.has(p.path) }));
  }

  const fields = entryFields(opened.config, match.entry, data);
  let fallback: DocumentPayload["fallback"];
  const defaultLocale = opened.config.site.default_locale;
  if (opened.config.site.locale_fallback && match.entry.localized && defaultLocale && match.locale !== defaultLocale) {
    fallback = null;
    try {
      const defaultPath = entryFilePath(match.entry, { locale: defaultLocale, slug: match.slug });
      const defaultFile = await opened.store.read(defaultPath);
      if (defaultFile) {
        const defaultData = parseContent(decodeText(defaultFile.bytes), match.entry.format).data;
        fallback = { locale: defaultLocale, values: projectValues(defaultData, entryFields(opened.config, match.entry, defaultData)) };
      }
    } catch {
      fallback = null;
    }
  }

  return {
    path,
    entryName: match.entry.name,
    locale: match.locale,
    slug: match.slug,
    label: documentLabel(match.entry, data, match.slug),
    sha: file?.sha ?? null,
    values: projectValues(data, fields),
    ...(match.entry.seasonal && opened.config.seasons ? { seasonIds: availableSeasons(data, opened.config.seasons.list.map((s) => s.id)) } : {}),
    ...(fallback !== undefined ? { fallback } : {}),
    exists: Boolean(file),
    canWrite: can(opened.access.role, "content:write"),
    translations,
    ...(match.entry.promote?.length && file ? { promotions: await promotionStates(opened, siteSlug, match, data) } : {}),
  };
}

// ——— Mettre en avant (clé promote) ———

type PromotionTarget = {
  path: string;
  entry: ContentEntry;
  href: string;
  file: { sha: string; bytes: Uint8Array } | null;
  data: Data;
};

async function promotionTarget(opened: OpenedSite, siteSlug: string, path: string): Promise<PromotionTarget | null> {
  const target = opened.store.match(path);
  if (target.kind !== "entry") return null;
  const file = await opened.store.read(path);
  const parsed = file ? parseContent(decodeText(file.bytes), target.entry.format) : null;
  return {
    path,
    entry: target.entry,
    href: entryHref(siteSlug, target.entry, { locale: target.locale, slug: target.slug }),
    file,
    data: parsed?.data ?? {},
  };
}

async function promotionStates(opened: OpenedSite, siteSlug: string, match: Extract<PathMatch, { kind: "entry" }>, data: Data): Promise<PromotionState[]> {
  const ctx: PromoteContext = { data, slug: match.slug, locale: match.locale };
  const states: PromotionState[] = [];
  for (const [index, promotion] of (match.entry.promote ?? []).entries()) {
    if (!promoteApplies(promotion, match.locale)) continue;
    const target = await promotionTarget(opened, siteSlug, promoteTarget(promotion, match.locale)).catch(() => null);
    if (!target?.file) {
      states.push({ index, label: promotion.label, present: false, href: "", problem: "Fichier cible introuvable." });
      continue;
    }
    const list = valueAtPath(target.data, promotion.list);
    states.push({ index, label: promotion.label, present: isPromoted(list, promotion, promoteKey(promotion, ctx)), href: target.href });
  }
  return states;
}

export type PromoteResult = { present: boolean; commitSha?: string; targetHref: string };

/**
 * Ajoute (ou retire) la carte du document dans la liste cible, en un commit au nom de la personne.
 * La carte est construite côté serveur à partir de la version enregistrée du document.
 */
export async function promoteDocument(
  actor: Actor,
  siteSlug: string,
  input: { path: string; index: number; action: "add" | "remove" },
  ip?: string | null,
): Promise<PromoteResult> {
  const opened = await open(actor, siteSlug, "content:write");
  const match = contentMatch(opened, input.path);
  const promotion = match.entry.promote?.[input.index];
  if (!promotion || !promoteApplies(promotion, match.locale)) throw notFound("Cette mise en avant");

  const source = await opened.store.read(input.path);
  if (!source) throw new AppError("Enregistrez ce contenu avant de le mettre en avant.");
  const sourceData = parseContent(decodeText(source.bytes), match.entry.format).data;
  const ctx: PromoteContext = { data: sourceData, slug: match.slug, locale: match.locale };
  const key = promoteKey(promotion, ctx);
  if (!key) throw new AppError(`Le champ « ${promotion.match} » de la carte est vide : renseignez l'adresse du contenu puis enregistrez.`);

  const targetPath = promoteTarget(promotion, match.locale);
  const target = await promotionTarget(opened, siteSlug, targetPath);
  if (!target?.file) throw notFound("La page de destination");
  const original = decodeText(target.file.bytes);
  const parsed = parseContent(original, target.entry.format);
  const list = promoteListField(entryFields(opened.config, target.entry, parsed.data), promotion.list);
  if (!list || list.item.type !== "object") throw new AppError(`« ${promotion.list} » n'est pas une liste de « ${target.entry.label} ».`);

  const current = valueAtPath(parsed.data, promotion.list);
  const next =
    input.action === "add"
      ? withPromoted(current, promotion, buildPromotedItem(promotion, ctx, list.item, cleanValue))
      : withoutPromoted(current, promotion, key);
  if (deepEqual(next, Array.isArray(current) ? current : [])) return { present: input.action === "add", targetHref: target.href };

  const text = serializeContent(parsed, [{ path: promotion.list.split("."), value: next }], original);
  const label = documentLabel(match.entry, sourceData, match.slug);
  const suffix = match.locale ? ` (${match.locale})` : "";
  const message = input.action === "add" ? `Mise en avant sur ${promotion.label} : ${label}${suffix}` : `Retrait de ${promotion.label} : ${label}${suffix}`;
  try {
    const commit = await opened.store.commit({
      message,
      author: authorOf(actor),
      changes: [{ path: targetPath, bytes: encodeText(text) }],
      expected: { [targetPath]: target.file.sha },
    });
    await touchSiteHead(opened.access.site.id, commit, actor, message);
    await recordAudit({
      actor,
      organizationId: opened.access.site.organizationId,
      siteId: opened.access.site.id,
      action: "content.update",
      target: targetPath,
      commitSha: commit.sha,
      meta: { promote: input.action, source: input.path, list: promotion.list },
      ip,
    });
    return { present: input.action === "add", commitSha: commit.sha, targetHref: target.href };
  } catch (error) {
    if (error instanceof ConflictError) throw new AppError("La page de destination vient d'être modifiée. Réessayez.", "conflict");
    throw error;
  }
}

// ——— Écriture ———

export type SaveResult =
  | { status: "saved"; sha: string; commitSha: string; date: string }
  | { status: "unchanged" }
  | { status: "invalid"; errors: ValidationErrors }
  | { status: "conflict"; theirs: { sha: string | null; values: Values }; author?: string };

export async function saveDocument(
  actor: Actor,
  siteSlug: string,
  input: { path: string; baseSha: string | null; values: Values; action?: "Mise à jour" | "Restauration" | "Résolution de conflit" },
  ip?: string | null,
): Promise<SaveResult> {
  const opened = await open(actor, siteSlug, "content:write");
  const match = contentMatch(opened, input.path);
  const { entry } = match;

  const current = await opened.store.read(input.path);
  const original = current ? decodeText(current.bytes) : "";
  const parsed = current ? parseContent(original, entry.format) : emptyDocument(entry);
  // Contenu saisonnier : les couches des saisons sont validées et écrites avec le reste.
  const fields = entryFields(opened.config, entry, parsed.data);

  const validation = validateValues(input.values, fields);
  if (!validation.ok) return { status: "invalid", errors: validation.errors };

  if ((current?.sha ?? null) !== input.baseSha) {
    return conflictPayload(opened, entry, input.path, current, opened.config);
  }

  const ops = computeOperations(parsed.data, input.values, fields, cleanValue);
  if (ops.length === 0 && current) return { status: "unchanged" };

  const text = current ? serializeContent(parsed, ops, original) : newDocumentText(entry, stripInternal(input.values), parsed.data);
  const bytes = encodeText(text);
  const label = documentLabel(entry, parseContent(text, entry.format).data, match.slug);
  const message = commitMessage(input.action ?? "Mise à jour", entry, label, match.locale);

  try {
    const commit = await opened.store.commit({
      message,
      author: authorOf(actor),
      changes: [{ path: input.path, bytes }],
      expected: { [input.path]: input.baseSha },
    });
    await touchSiteHead(opened.access.site.id, commit, actor, message);
    await recordAudit({
      actor,
      organizationId: opened.access.site.organizationId,
      siteId: opened.access.site.id,
      action: input.action === "Restauration" ? "content.restore" : input.action === "Résolution de conflit" ? "conflict.resolve" : "content.update",
      target: input.path,
      commitSha: commit.sha,
      meta: { fields: ops.map((op) => op.path.join(".")).slice(0, 50) },
      ip,
    });
    return { status: "saved", sha: await gitBlobSha(bytes), commitSha: commit.sha, date: commit.date };
  } catch (error) {
    if (error instanceof ConflictError) return conflictPayload(opened, entry, input.path, await opened.store.read(input.path), opened.config);
    throw error;
  }
}

async function conflictPayload(
  opened: OpenedSite,
  entry: ContentEntry,
  path: string,
  current: { sha: string; bytes: Uint8Array } | null,
  config: SiteConfig,
): Promise<SaveResult> {
  const data = current ? parseContent(decodeText(current.bytes), entry.format).data : {};
  // Qui a modifié le fichier entre-temps ? (dernier commit qui le touche)
  const [last] = await opened.store.log({ paths: [path], limit: 1 }).catch(() => []);
  const author = last?.author.name;
  return { status: "conflict", theirs: { sha: current?.sha ?? null, values: projectValues(data, entryFields(config, entry, data)) }, author };
}

function emptyDocument(entry: ContentEntry) {
  return parseContent(entry.format === "json" ? "{}\n" : entry.format === "yaml" ? "" : "", entry.format);
}

/** Texte d'un nouveau fichier : champs dans l'ordre du schéma, format par défaut du dépôt. */
function newDocumentText(entry: ContentEntry, values: Values, base: Data): string {
  const data: Data = { ...base };
  for (const field of entry.fields) {
    if (field.name === MARKDOWN_BODY && entry.format === "md") continue;
    const value = values[field.name] ?? stripInternal(emptyValue(field));
    data[field.name] = cleanValue(field, value);
  }
  if (entry.format === "json") return `${JSON.stringify(data, null, 2)}\n`;
  if (entry.format === "yaml") return stringifyYaml(data, { lineWidth: 0 });
  const body = String(values[MARKDOWN_BODY] ?? "");
  const front = stringifyYaml(data, { lineWidth: 0 });
  return `---\n${front}---\n\n${body.trim()}\n`;
}

export async function createEntry(
  actor: Actor,
  siteSlug: string,
  input: { entryName: string; locale?: string; title: string },
  ip?: string | null,
): Promise<{ path: string }> {
  const opened = await open(actor, siteSlug, "content:write");
  const entry = entryByName(opened.config, input.entryName);
  if (entry.type !== "collection" || !entry.create) throw forbidden("La création est désactivée pour ce contenu.");
  if (entry.localized && (!input.locale || !opened.config.site.locales.includes(input.locale))) {
    throw new AppError("Langue invalide.");
  }
  const title = input.title.trim();
  if (!title) throw new AppError("Donnez un nom à ce contenu.");
  const baseSlug = slugify(title) || "sans-titre";

  // Identifiant libre dans le dossier : « suite », « suite-2 »…
  const existing = new Set(
    (await opened.store.list(collectionDir(entry, input.locale))).map((f) => stripExtension(basename(f.path))),
  );
  let slug = baseSlug;
  for (let n = 2; existing.has(slug); n++) slug = `${baseSlug}-${n}`;
  const path = entryFilePath(entry, { locale: input.locale, slug });

  const values = stripInternal(projectValues({}, entry.fields));
  if (entry.label_field && !entry.label_field.includes(".")) values[entry.label_field] = title;
  const text = newDocumentText(entry, values, {});
  const message = commitMessage("Création", entry, title, input.locale);
  const commit = await opened.store.commit({
    message,
    author: authorOf(actor),
    changes: [{ path, bytes: encodeText(text) }],
    expected: { [path]: null },
  });
  await touchSiteHead(opened.access.site.id, commit, actor, message);
  await recordAudit({
    actor,
    organizationId: opened.access.site.organizationId,
    siteId: opened.access.site.id,
    action: "content.create",
    target: path,
    commitSha: commit.sha,
    ip,
  });
  return { path };
}

export async function deleteEntry(
  actor: Actor,
  siteSlug: string,
  input: { path: string; baseSha: string },
  ip?: string | null,
): Promise<{ commitSha: string }> {
  const opened = await open(actor, siteSlug, "content:write");
  const match = contentMatch(opened, input.path);
  if (match.entry.type !== "collection" || !match.entry.delete) throw forbidden("La suppression est désactivée pour ce contenu.");
  const current = await opened.store.read(input.path);
  if (!current) throw notFound("Ce contenu");
  const label = documentLabel(match.entry, parseContent(decodeText(current.bytes), match.entry.format).data, match.slug);
  const message = commitMessage("Suppression", match.entry, label, match.locale);
  try {
    const commit = await opened.store.commit({
      message,
      author: authorOf(actor),
      changes: [{ path: input.path, delete: true }],
      expected: { [input.path]: input.baseSha },
    });
    await touchSiteHead(opened.access.site.id, commit, actor, message);
    await recordAudit({
      actor,
      organizationId: opened.access.site.organizationId,
      siteId: opened.access.site.id,
      action: "content.delete",
      target: input.path,
      commitSha: commit.sha,
      ip,
    });
    return { commitSha: commit.sha };
  } catch (error) {
    if (error instanceof ConflictError) {
      throw new AppError("Ce contenu a été modifié entre-temps. Rechargez la page avant de le supprimer.", "conflict");
    }
    throw error;
  }
}

export { EXTENSIONS };
