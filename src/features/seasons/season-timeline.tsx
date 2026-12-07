import * as React from "react";
import type { SeasonDef } from "@/lib/config/schema";
import { seasonOn, type SeasonCalendar } from "@/lib/seasons/resolve";
import { t } from "@/lib/i18n";

/** AAAA-MM-JJ de chaque jour d'une année civile. */
function daysOf(year: number): string[] {
  const days: string[] = [];
  for (let d = new Date(Date.UTC(year, 0, 1)); d.getUTCFullYear() === year; d.setUTCDate(d.getUTCDate() + 1)) days.push(d.toISOString().slice(0, 10));
  return days;
}

const MONTHS = Array.from({ length: 12 }, (_, m) => new Intl.DateTimeFormat("fr-FR", { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2000, m, 1))));

/** Frise de l'année : un segment par jour, aux couleurs des saisons ; les jours non couverts sont hachurés. */
export function SeasonTimeline({ calendar, seasons, today }: { calendar: SeasonCalendar; seasons: SeasonDef[]; today: string }) {
  const year = Number(today.slice(0, 4));
  const days = React.useMemo(() => daysOf(year), [year]);
  // Le calendrier seul (sans forçage) : c'est lui que la frise décrit.
  const cells = React.useMemo(() => days.map((day) => seasonOn({ ...calendar, mode: "auto" }, day)), [days, calendar]);
  const color = (id: string) => seasons.find((s) => s.id === id)?.color ?? "var(--surface-3)";
  const todayIndex = days.indexOf(today);
  const monthStarts = MONTHS.map((_, m) => days.findIndex((d) => d.slice(5, 7) === String(m + 1).padStart(2, "0")));
  const hasGaps = cells.some((c) => c.reason === "default");

  return (
    <div>
      <div className="relative pt-5" role="img" aria-label={t("seasons.timeline.aria", { year })}>
        <div className="flex h-8 overflow-hidden rounded-lg ring-1 ring-border ring-inset">
          {cells.map((cell, i) => (
            <span
              key={days[i]}
              className="h-full flex-1"
              style={
                cell.reason === "default"
                  ? { backgroundColor: "var(--surface-2)", backgroundImage: `repeating-linear-gradient(135deg, ${color(cell.season)} 0 2px, transparent 2px 5px)` }
                  : { backgroundColor: color(cell.season) }
              }
            />
          ))}
        </div>
        {todayIndex >= 0 && (
          <div className="pointer-events-none absolute top-0 bottom-0 flex flex-col items-center" style={{ left: `${((todayIndex + 0.5) / days.length) * 100}%`, transform: "translateX(-50%)" }}>
            <span className="rounded-sm bg-foreground px-1.5 py-px text-[10px] leading-4 font-medium whitespace-nowrap text-background">{t("seasons.timeline.today")}</span>
            <span className="w-px flex-1 bg-foreground" />
          </div>
        )}
      </div>
      <div className="relative mt-1.5 h-4 text-xs text-subtle" aria-hidden>
        {monthStarts.map((start, m) => (
          <span key={m} className="absolute capitalize" style={{ left: `${(start / days.length) * 100}%` }}>
            {MONTHS[m]}
          </span>
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted">
        {seasons.map((s) => (
          <li key={s.id} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ backgroundColor: s.color }} aria-hidden />
            {s.label}
          </li>
        ))}
        {hasGaps && (
          <li className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm ring-1 ring-border ring-inset" style={{ backgroundImage: "repeating-linear-gradient(135deg, var(--subtle-foreground) 0 1.5px, transparent 1.5px 3.5px)" }} aria-hidden />
            {t("seasons.timeline.byDefault")}
          </li>
        )}
      </ul>
    </div>
  );
}
