import type { SeasonCalendar } from "./resolve";

/**
 * Le calendrier vu comme des « valeurs de formulaire » (mêmes formes que les autres documents) :
 * le CMS réutilise ainsi la fusion à trois versions, le compteur de modifications et l'historique.
 * Aucun champ vide n'est écrit dans le fichier (voir server/services/seasons.ts).
 */

export type CalendarValues = {
  timezone: string;
  mode: "auto" | "forced";
  forced: { season: string; until: string };
  default: string;
  periods: Array<{ season: string; from: string; to: string }>;
};

export function calendarToValues(cal: SeasonCalendar): CalendarValues {
  return {
    timezone: cal.timezone ?? "",
    mode: cal.mode === "forced" ? "forced" : "auto",
    forced: { season: cal.forced?.season ?? "", until: cal.forced?.until ?? "" },
    default: cal.default,
    periods: cal.periods.map((p) => ({ season: p.season, from: p.from, to: p.to })),
  };
}

export function valuesToCalendar(values: CalendarValues): SeasonCalendar {
  return {
    timezone: values.timezone || undefined,
    mode: values.mode,
    ...(values.mode === "forced" ? { forced: { season: values.forced.season || undefined, until: values.forced.until || undefined } } : {}),
    default: values.default,
    periods: values.periods.map((p) => ({ season: p.season, from: p.from, to: p.to })),
  };
}

/** « 2026-10-15 » → « 15/10/2026 ». */
export function formatIso(iso: string): string {
  return `${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** Message de commit lisible pour un changement de calendrier. */
export function calendarMessage(before: SeasonCalendar | null, after: SeasonCalendar, label: (id: string) => string): string {
  if (after.mode === "forced" && after.forced?.season) {
    const changed = before?.mode !== "forced" || before.forced?.season !== after.forced.season || before.forced?.until !== after.forced.until;
    if (changed) return `Saisons : ${label(after.forced.season)} forcé${after.forced.until ? ` jusqu'au ${formatIso(after.forced.until)}` : ""}`;
  }
  if (before?.mode === "forced" && after.mode !== "forced") return "Saisons : retour au calendrier automatique";
  return before ? "Saisons : calendrier modifié" : "Saisons : calendrier créé";
}
