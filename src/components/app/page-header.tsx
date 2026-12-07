import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export type Crumb = { label: string; href?: string };

/** En-tête de page : fil d'Ariane, titre, description et actions. */
export function PageHeader({
  crumbs,
  title,
  description,
  actions,
  className,
  serif = false,
  compact = false,
}: {
  crumbs?: Crumb[];
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  serif?: boolean;
  /** Version resserrée (éditeur visuel) : fil d'Ariane sur une ligne, titre plus petit. */
  compact?: boolean;
}) {
  return (
    <div className={cn(compact ? "@container px-4 pt-3 pb-2 sm:px-5" : "flex flex-col gap-4 px-4 pt-6 pb-5 sm:px-8 sm:pt-8 md:flex-row md:items-end", className)}>
      <div className={cn(compact ? "flex flex-col gap-2 @3xl:flex-row @3xl:items-end @3xl:gap-4" : "contents")}>
      <div className="min-w-0 flex-1">
        {crumbs && crumbs.length > 0 && (
          <nav aria-label="Fil d'Ariane" className={compact ? "mb-1" : "mb-2"}>
            <ol className={cn("flex items-center gap-1 text-muted", compact ? "flex-nowrap text-xs" : "flex-wrap text-sm")}>
              {crumbs.map((crumb, i) => (
                <li key={i} className={cn("flex items-center gap-1", compact && "min-w-0 last:shrink-[2]")}>
                  {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-subtle" aria-hidden />}
                  {crumb.href ? (
                    <Link href={crumb.href} className={cn("rounded-sm transition-colors hover:text-foreground focus-ring", compact && "truncate")} data-focus-ring>
                      {crumb.label}
                    </Link>
                  ) : (
                    <span aria-current="page" className={cn(compact && "truncate")}>
                      {crumb.label}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </nav>
        )}
        <h1
          className={cn(
            "truncate text-foreground",
            serif ? "font-display text-4xl leading-tight sm:text-5xl" : compact ? "text-lg font-semibold tracking-[-0.015em]" : "text-2xl font-semibold tracking-[-0.02em]",
          )}
        >
          {title}
        </h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}
