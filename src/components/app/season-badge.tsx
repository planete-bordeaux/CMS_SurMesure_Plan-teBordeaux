import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";

export type SeasonBadgeData = { id: string; label: string; color: string };

/** Saison affichée sur le site : pastille de la couleur de la saison + son nom. */
export function SeasonBadge({ season, className, compact = false }: { season: SeasonBadgeData; className?: string; compact?: boolean }) {
  return (
    <span
      title={t("seasons.badge", { season: season.label })}
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1.5 rounded-full bg-surface-2 px-2 text-xs font-medium whitespace-nowrap text-foreground ring-1 ring-border ring-inset",
        compact && "px-1.5",
        className,
      )}
    >
      <span className="size-2 rounded-full" style={{ backgroundColor: season.color }} aria-hidden />
      {season.label}
    </span>
  );
}
