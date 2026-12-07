import { cn } from "@/lib/utils";

/** Bloc de chargement avec reflet animé (désactivé si mouvement réduit). */
export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden
      className={cn(
        "animate-shimmer rounded-md bg-surface-2",
        "bg-[linear-gradient(90deg,transparent_0%,var(--surface-3)_50%,transparent_100%)] bg-size-[200%_100%] bg-no-repeat",
        className,
      )}
      {...props}
    />
  );
}
