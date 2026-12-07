import { Skeleton } from "@/components/ui/skeleton";

/** Squelettes de chargement (affichés pendant le chargement serveur d'une page). */
export function PageSkeleton({ variant = "list" }: { variant?: "list" | "dashboard" | "editor" | "grid" | "timeline" }) {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-8 pb-16 sm:px-8" aria-busy="true" aria-label="Chargement">
      <Skeleton className="mb-3 h-3.5 w-40" />
      <Skeleton className="mb-8 h-8 w-64" />
      {variant === "dashboard" && (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-32 rounded-xl" />
            ))}
          </div>
          <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="h-[72px] rounded-xl" />
            ))}
          </div>
        </>
      )}
      {variant === "list" && (
        <>
          <div className="mb-4 flex gap-3">
            <Skeleton className="h-8 w-72" />
            <Skeleton className="h-8 w-32" />
          </div>
          <div className="overflow-hidden rounded-xl border border-border bg-surface">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-6 border-b border-border px-4 py-4 last:border-0">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-4 flex-1" />
                <Skeleton className="h-4 w-24" />
              </div>
            ))}
          </div>
        </>
      )}
      {variant === "editor" && (
        <div className="max-w-3xl space-y-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="space-y-4 rounded-xl border border-border bg-surface p-5">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-20 w-full" />
            </div>
          ))}
        </div>
      )}
      {variant === "grid" && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {Array.from({ length: 10 }, (_, i) => (
            <Skeleton key={i} className="aspect-[4/3] rounded-xl" />
          ))}
        </div>
      )}
      {variant === "timeline" && (
        <div className="max-w-3xl space-y-5">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex gap-3">
              <Skeleton className="size-7 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-1/4" />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
