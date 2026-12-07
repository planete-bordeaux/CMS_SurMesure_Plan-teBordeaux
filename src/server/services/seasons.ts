import "server-only";
import { z } from "zod";
import type { SeasonsConfig } from "@/lib/config/schema";
import { decodeText, encodeText, parseContent, serializeContent, type Data, type Operation } from "@/lib/content/document";
import { computeOperations, type Values } from "@/lib/content/values";
import { calendarMessage, calendarToValues, valuesToCalendar, type CalendarValues } from "@/lib/seasons/calendar-values";
import { calendarFields } from "@/lib/seasons/fields";
import {
  DEFAULT_TIMEZONE,
  activeSeason,
  nextSwitches,
  normalizeCalendar,
  validateCalendar,
  type ActiveSeason,
  type SeasonCalendar,
  type SeasonSwitch,
} from "@/lib/seasons/resolve";
import { gitBlobSha } from "@/lib/store/blob-sha";
import { ConflictError } from "@/lib/store/types";
import { requireSiteAccess, type Actor, type SiteAccess } from "../access";
import { recordAudit } from "../audit";
import { AppError, notFound } from "../errors";
import { openSite, type OpenedSite } from "../site-store";
import { authorOf, touchSiteHead } from "./content";

/**
 * Module « Saisons » : lecture et écriture du calendrier (content/saisons.json par défaut).
 * Le CMS écrit le fichier, le site le lit et calcule lui-même la saison à chaque requête.
 * Chaque fonction vérifie les droits ; sans bloc `seasons` dans la config, le module « n'existe pas ».
 */

async function openSeasons(access: SiteAccess): Promise<{ opened: OpenedSite; seasons: SeasonsConfig }> {
  const opened = await openSite(access);
  if (!opened.config.seasons) throw notFound("Cette page");
  return { opened, seasons: opened.config.seasons };
}

function labelOf(seasons: SeasonsConfig) {
  return (id: string) => seasons.list.find((s) => s.id === id)?.label ?? id;
}

async function readCalendar(opened: OpenedSite, seasons: SeasonsConfig) {
  const file = await opened.store.read(seasons.file);
  let raw: unknown = null;
  if (file) {
    try {
      raw = JSON.parse(decodeText(file.bytes));
    } catch {
      throw new AppError("Le fichier des saisons n'est pas un JSON valide : corrigez-le depuis le dépôt.", "invalid");
    }
  }
  const calendar = normalizeCalendar(raw, { timezone: seasons.timezone, default: seasons.list[0]!.id });
  return { calendar, sha: file?.sha ?? null, exists: Boolean(file), data: (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Data, text: file ? decodeText(file.bytes) : "" };
}

// ——— Lecture ———

export type SeasonsView = {
  site: { slug: string; name: string; url: string | null; previewUrl: string | null; defaultLocale: string | null };
  seasons: SeasonsConfig;
  exists: boolean;
  sha: string | null;
  values: CalendarValues;
  canWrite: boolean;
  /** Instant du serveur (l'écran calcule « aujourd'hui » dans le fuseau de l'établissement). */
  now: string;
  today: ActiveSeason;
  next: SeasonSwitch[];
};

export async function getSeasonsView(actor: Actor, siteSlug: string): Promise<SeasonsView> {
  const access = await requireSiteAccess(actor, siteSlug);
  const { opened, seasons } = await openSeasons(access);
  const { calendar, sha, exists } = await readCalendar(opened, seasons);
  const now = new Date();
  return {
    site: { slug: access.site.slug, name: access.site.name, url: access.site.url, previewUrl: access.site.previewUrl, defaultLocale: opened.config.site.default_locale ?? null },
    seasons,
    exists,
    sha,
    values: calendarToValues(calendar),
    canWrite: access.role !== "viewer",
    now: now.toISOString(),
    today: activeSeason(calendar, now),
    next: nextSwitches(calendar, now, 3),
  };
}

export type SeasonBadge = { id: string; label: string; color: string; reason: ActiveSeason["reason"] };

/** Saison affichée aujourd'hui sur le site (badge de l'en-tête et de l'accueil), null si le module est absent. */
export async function seasonBadge(access: SiteAccess): Promise<SeasonBadge | null> {
  try {
    return await seasonBadgeOf(await openSite(access));
  } catch {
    return null;
  }
}

export async function seasonBadgeOf(opened: OpenedSite): Promise<SeasonBadge | null> {
  try {
    const seasons = opened.config.seasons;
    if (!seasons) return null;
    const { calendar } = await readCalendar(opened, seasons);
    const active = activeSeason(calendar);
    const def = seasons.list.find((s) => s.id === active.season);
    return def ? { id: def.id, label: def.label, color: def.color, reason: active.reason } : null;
  } catch {
    return null;
  }
}

// ——— Écriture ———

const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const calendarInput = z.object({
  baseSha: z.string().regex(/^[0-9a-f]{40}$/).nullable(),
  calendar: z.object({
    timezone: z.string().max(60),
    mode: z.enum(["auto", "forced"]),
    forced: z.object({ season: z.string().max(60), until: z.string().refine((v) => v === "" || isoDate.test(v), "Date invalide.") }),
    default: z.string().max(60),
    periods: z.array(z.object({ season: z.string().max(60), from: z.string().max(10), to: z.string().max(10) })).max(200),
  }),
});

export type SaveCalendarResult =
  | { status: "saved"; sha: string; commitSha: string }
  | { status: "unchanged" }
  | { status: "invalid"; errors: string[] }
  | { status: "conflict"; theirs: { sha: string | null; values: CalendarValues }; author?: string };

/** Opérations d'écriture : chirurgicales, sans jamais écrire de champ vide. */
function calendarOperations(data: Data, values: CalendarValues, seasons: SeasonsConfig): Operation[] {
  const ops = computeOperations(data, values as unknown as Values, calendarFields(seasons));
  const forcedBefore = data.forced !== undefined;
  if (values.mode !== "forced") {
    // Retour en automatique : le forçage disparaît du fichier.
    const kept = ops.filter((op) => op.path[0] !== "forced");
    return forcedBefore ? [...kept, { path: ["forced"], remove: true }] : kept;
  }
  // Forçage sans date de fin : on retire la clé plutôt que d'écrire "".
  return ops.flatMap((op): Operation[] => (op.path[0] === "forced" && op.path[1] === "until" && op.value === "" ? [{ path: op.path, remove: true }] : [op]));
}

export async function saveCalendar(actor: Actor, siteSlug: string, raw: unknown, ip?: string | null): Promise<SaveCalendarResult> {
  const access = await requireSiteAccess(actor, siteSlug, "content:write");
  const { opened, seasons } = await openSeasons(access);
  const input = calendarInput.parse(raw);
  const values = input.calendar as CalendarValues;
  const calendar = valuesToCalendar(values);

  const report = validateCalendar(calendar, seasons.list.map((s) => s.id));
  if (report.errors.length) return { status: "invalid", errors: report.errors.map((e) => e.message) };

  const current = await readCalendar(opened, seasons);
  if (current.sha !== input.baseSha) return conflictPayload(opened, seasons, current);

  let text: string;
  if (current.exists) {
    const parsed = parseContent(current.text, "json");
    const ops = calendarOperations(parsed.data, values, seasons);
    if (ops.length === 0) return { status: "unchanged" };
    text = serializeContent(parsed, ops, current.text);
  } else {
    text = `${JSON.stringify({ ...calendar, forced: values.mode === "forced" ? calendar.forced : undefined }, null, 2)}\n`;
  }

  const message = calendarMessage(current.exists ? current.calendar : null, calendar, labelOf(seasons));
  try {
    const bytes = encodeText(text);
    const commit = await opened.store.commit({
      message,
      author: authorOf(actor),
      changes: [{ path: seasons.file, bytes }],
      expected: { [seasons.file]: input.baseSha },
    });
    await touchSiteHead(access.site.id, commit, actor, message);
    await recordAudit({
      actor,
      organizationId: access.site.organizationId,
      siteId: access.site.id,
      action: "seasons.update",
      target: seasons.file,
      commitSha: commit.sha,
      meta: { mode: values.mode, season: values.mode === "forced" ? values.forced.season : undefined, until: values.forced.until || undefined },
      ip,
    });
    return { status: "saved", sha: await gitBlobSha(bytes), commitSha: commit.sha };
  } catch (error) {
    if (error instanceof ConflictError) return conflictPayload(opened, seasons, await readCalendar(opened, seasons));
    throw error;
  }
}

async function conflictPayload(opened: OpenedSite, seasons: SeasonsConfig, current: Awaited<ReturnType<typeof readCalendar>>): Promise<SaveCalendarResult> {
  const [last] = await opened.store.log({ paths: [seasons.file], limit: 1 }).catch(() => []);
  return { status: "conflict", theirs: { sha: current.sha, values: calendarToValues(current.calendar) }, author: last?.author.name };
}

/** Crée le fichier calendrier (un commit) à partir de la liste des saisons du site. */
export async function createCalendarFile(actor: Actor, siteSlug: string, ip?: string | null): Promise<{ sha: string }> {
  const access = await requireSiteAccess(actor, siteSlug, "content:write");
  const { opened, seasons } = await openSeasons(access);
  if (await opened.store.read(seasons.file)) throw new AppError("Le calendrier existe déjà.", "conflict");
  const calendar: SeasonCalendar = { timezone: seasons.timezone || DEFAULT_TIMEZONE, mode: "auto", default: seasons.list[0]!.id, periods: [] };
  const bytes = encodeText(`${JSON.stringify(calendar, null, 2)}\n`);
  const message = "Saisons : calendrier créé";
  try {
    const commit = await opened.store.commit({ message, author: authorOf(actor), changes: [{ path: seasons.file, bytes }], expected: { [seasons.file]: null } });
    await touchSiteHead(access.site.id, commit, actor, message);
    await recordAudit({ actor, organizationId: access.site.organizationId, siteId: access.site.id, action: "seasons.update", target: seasons.file, commitSha: commit.sha, meta: { created: true }, ip });
    return { sha: await gitBlobSha(bytes) };
  } catch (error) {
    if (error instanceof ConflictError) throw new AppError("Le calendrier vient d'être créé par quelqu'un d'autre. Rechargez la page.", "conflict");
    throw error;
  }
}
