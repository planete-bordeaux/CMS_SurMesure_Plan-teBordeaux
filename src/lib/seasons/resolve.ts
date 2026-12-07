/**
 * Saison active d'un site — MODULE DE RÉFÉRENCE, sans aucune dépendance.
 *
 * Ce fichier est copiable tel quel dans un site client : le CMS (affichage « saison du jour »,
 * « prochaines bascules ») et les sites (calcul à chaque requête) doivent donner exactement le
 * même résultat. Voir README › « Rendre un site saisonnier ».
 *
 * Calendrier (content/saisons.json) :
 *   { timezone, mode: "auto" | "forced", forced: { season, until? }, default, periods: [
 *       { season, from: "12-01", to: "04-15" },              // annuelle (MM-JJ), peut enjamber le 31/12
 *       { season, from: "2027-06-12", to: "2027-09-19" } ] } // datée (AAAA-MM-JJ), prioritaire
 */

export type SeasonPeriod = { season: string; from: string; to: string };

export type SeasonCalendar = {
  timezone?: string;
  mode?: "auto" | "forced";
  /** until : AAAA-MM-JJ inclus, facultatif ; après, retour au calendrier. */
  forced?: { season?: string; until?: string };
  default: string;
  periods: SeasonPeriod[];
};

export type SeasonReason = "forced" | "dated" | "recurring" | "default";
export type ActiveSeason = { season: string; reason: SeasonReason };

export const DEFAULT_TIMEZONE = "Europe/Paris";
/** Identifiant de saison : minuscules, chiffres, « - » ou « _ ». */
export const SEASON_ID = /^[a-z0-9][a-z0-9_-]*$/;

/** Date du jour AAAA-MM-JJ dans le fuseau de l'établissement. */
export function todayIn(timezone: string | undefined, now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone ?? DEFAULT_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Saison d'une date précise (AAAA-MM-JJ). */
export function seasonOn(cal: SeasonCalendar, today: string): ActiveSeason {
  const md = today.slice(5);
  if (cal.mode === "forced" && cal.forced?.season && (!cal.forced.until || today <= cal.forced.until)) {
    return { season: cal.forced.season, reason: "forced" };
  }
  for (const p of cal.periods) {
    if (p.from.length === 10 && p.from <= today && today <= p.to) return { season: p.season, reason: "dated" };
  }
  for (const p of cal.periods) {
    if (p.from.length === 5 && (p.from <= p.to ? md >= p.from && md <= p.to : md >= p.from || md <= p.to)) {
      return { season: p.season, reason: "recurring" };
    }
  }
  return { season: cal.default, reason: "default" };
}

export function activeSeason(cal: SeasonCalendar, now = new Date()): ActiveSeason {
  return seasonOn(cal, todayIn(cal.timezone, now));
}

// ——— Dates ———

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function isMonthDay(value: string): boolean {
  const match = /^(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [month, day] = [Number(match[1]), Number(match[2])];
  return month >= 1 && month <= 12 && day >= 1 && day <= DAYS_IN_MONTH[month - 1]!;
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return addDays(value, 0) === value;
}

/** « 12-01 » → « 1 déc. » / « 01/12 » selon le format demandé. */
export function formatMonthDay(md: string): string {
  return `${md.slice(3)}/${md.slice(0, 2)}`;
}

/** Tous les MM-JJ d'une année bissextile, dans l'ordre. */
export const MONTH_DAYS: string[] = DAYS_IN_MONTH.flatMap((count, month) =>
  Array.from({ length: count }, (_, day) => `${String(month + 1).padStart(2, "0")}-${String(day + 1).padStart(2, "0")}`),
);

/** Jours (MM-JJ) couverts par une période annuelle. */
function recurringDays(p: SeasonPeriod): string[] {
  return MONTH_DAYS.filter((md) => (p.from <= p.to ? md >= p.from && md <= p.to : md >= p.from || md <= p.to));
}

/** Saison annuelle de chaque jour de l'année (366 cases), ou null si non couvert. Sert à la frise. */
export function recurringCoverage(periods: SeasonPeriod[]): Array<string | null> {
  const coverage: Array<string | null> = MONTH_DAYS.map(() => null);
  for (const p of periods) {
    if (p.from.length !== 5 || !isMonthDay(p.from) || !isMonthDay(p.to)) continue;
    for (const md of recurringDays(p)) coverage[MONTH_DAYS.indexOf(md)] = p.season;
  }
  return coverage;
}

// ——— Prochaines bascules ———

export type SeasonSwitch = { date: string; from: string; to: string; reason: SeasonReason };

/** Prochaines dates où la saison active change (parcours jour par jour sur 400 jours). */
export function nextSwitches(cal: SeasonCalendar, now = new Date(), count = 3): SeasonSwitch[] {
  const start = todayIn(cal.timezone, now);
  const out: SeasonSwitch[] = [];
  let previous = seasonOn(cal, start);
  for (let day = 1; day <= 400 && out.length < count; day++) {
    const date = addDays(start, day);
    const current = seasonOn(cal, date);
    if (current.season !== previous.season) out.push({ date, from: previous.season, to: current.season, reason: current.reason });
    previous = current;
  }
  return out;
}

// ——— Validation ———

export type CalendarIssue = { path: string; message: string };
export type CalendarReport = { errors: CalendarIssue[]; warnings: CalendarIssue[] };

function validTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

function frDate(iso: string) {
  return `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** Plages de jours consécutifs non couverts, formatées « 16/04 → 30/04 ». */
function gapRanges(covered: boolean[]): string[] {
  const ranges: string[] = [];
  let start = -1;
  for (let i = 0; i <= covered.length; i++) {
    const gap = i < covered.length && !covered[i];
    if (gap && start < 0) start = i;
    if (!gap && start >= 0) {
      const a = formatMonthDay(MONTH_DAYS[start]!);
      const b = formatMonthDay(MONTH_DAYS[i - 1]!);
      ranges.push(start === i - 1 ? a : `${a} → ${b}`);
      start = -1;
    }
  }
  return ranges;
}

export function validateCalendar(cal: SeasonCalendar, seasonIds: string[], now = new Date()): CalendarReport {
  const errors: CalendarIssue[] = [];
  const warnings: CalendarIssue[] = [];
  const known = new Set(seasonIds);
  const err = (path: string, message: string) => errors.push({ path, message });

  if (cal.timezone && !validTimezone(cal.timezone)) err("timezone", `Fuseau horaire inconnu : « ${cal.timezone} » (ex. Europe/Paris).`);
  if (!cal.default) err("default", "Choisissez la saison par défaut.");
  else if (!known.has(cal.default)) err("default", `La saison par défaut « ${cal.default} » n'existe pas dans la configuration du site.`);

  if (cal.mode === "forced") {
    if (!cal.forced?.season) err("forced.season", "Choisissez la saison à forcer.");
    else if (!known.has(cal.forced.season)) err("forced.season", `La saison forcée « ${cal.forced.season} » n'existe pas dans la configuration du site.`);
    if (cal.forced?.until) {
      if (!isIsoDate(cal.forced.until)) err("forced.until", "La date de fin du forçage est invalide (attendu : AAAA-MM-JJ).");
      else if (cal.forced.until < todayIn(cal.timezone, now)) {
        warnings.push({ path: "forced.until", message: `Le forçage a expiré le ${frDate(cal.forced.until)} : le calendrier s'applique de nouveau.` });
      }
    }
  }

  const valid = new Set<number>();
  cal.periods.forEach((p, i) => {
    const at = `periods.${i}`;
    const label = `Période ${i + 1}`;
    if (!known.has(p.season)) err(`${at}.season`, `${label} : la saison « ${p.season} » n'existe pas dans la configuration du site.`);
    const dated = p.from.length === 10 || p.to.length === 10;
    const okFrom = dated ? isIsoDate(p.from) : isMonthDay(p.from);
    const okTo = dated ? isIsoDate(p.to) : isMonthDay(p.to);
    if (!okFrom) err(`${at}.from`, `${label} : date de début invalide « ${p.from} » (attendu : MM-JJ ou AAAA-MM-JJ).`);
    if (!okTo) err(`${at}.to`, `${label} : date de fin invalide « ${p.to} » (attendu : MM-JJ ou AAAA-MM-JJ).`);
    if (okFrom && okTo && (p.from.length !== p.to.length)) err(at, `${label} : les deux dates doivent avoir le même format (annuelle ou datée).`);
    else if (okFrom && okTo && dated && p.from > p.to) err(`${at}.to`, `${label} : la fin précède le début.`);
    else if (okFrom && okTo) valid.add(i);
  });

  // Chevauchements : entre périodes annuelles, et entre périodes datées.
  const indexes = [...valid];
  for (let a = 0; a < indexes.length; a++) {
    for (let b = a + 1; b < indexes.length; b++) {
      const [i, j] = [indexes[a]!, indexes[b]!];
      const [p, q] = [cal.periods[i]!, cal.periods[j]!];
      if (p.from.length !== q.from.length) continue;
      if (p.from.length === 10) {
        if (p.from <= q.to && q.from <= p.to) err(`periods.${j}`, `Les périodes ${i + 1} et ${j + 1} se chevauchent (dates précises).`);
      } else {
        const days = new Set(recurringDays(p));
        const shared = recurringDays(q).filter((md) => days.has(md));
        if (shared.length) err(`periods.${j}`, `Les périodes ${i + 1} et ${j + 1} se chevauchent (dès le ${formatMonthDay(shared[0]!)}).`);
      }
    }
  }

  // Jours non couverts par le calendrier annuel : c'est la saison par défaut qui s'applique.
  if (cal.periods.length === 0) {
    warnings.push({ path: "periods", message: `Aucune période : la saison par défaut (${cal.default || "?"}) s'applique toute l'année.` });
  } else {
    const coverage = recurringCoverage(cal.periods.filter((_, i) => valid.has(i)));
    const gaps = gapRanges(coverage.map((s) => s !== null));
    if (gaps.length) {
      warnings.push({
        path: "periods",
        message: `Jours non couverts par le calendrier annuel (${gaps.slice(0, 3).join(", ")}${gaps.length > 3 ? "…" : ""}) : la saison par défaut (${cal.default || "?"}) s'appliquera.`,
      });
    }
  }
  return { errors, warnings };
}

// ——— Lecture du fichier ———

/** Calendrier normalisé à partir d'un JSON quelconque (champs manquants remplacés par des valeurs neutres). */
export function normalizeCalendar(raw: unknown, fallback: { timezone?: string; default: string }): SeasonCalendar {
  const o = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  const periods = Array.isArray(o.periods)
    ? o.periods
        .filter((p): p is Record<string, unknown> => typeof p === "object" && p !== null)
        .map((p) => ({ season: str(p.season) ?? "", from: str(p.from) ?? "", to: str(p.to) ?? "" }))
    : [];
  const forced = typeof o.forced === "object" && o.forced !== null ? (o.forced as Record<string, unknown>) : undefined;
  return {
    timezone: str(o.timezone) ?? fallback.timezone,
    mode: o.mode === "forced" ? "forced" : "auto",
    ...(forced ? { forced: { season: str(forced.season), until: str(forced.until) } } : {}),
    default: str(o.default) ?? fallback.default,
    periods,
  };
}
