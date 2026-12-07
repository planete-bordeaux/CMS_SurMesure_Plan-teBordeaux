import { cn } from "@/lib/utils";
import { Illustration, type IllustrationName } from "./illustrations";

export function EmptyState({
  illustration,
  title,
  description,
  action,
  className,
  size = "md",
}: {
  illustration: IllustrationName;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  size?: "sm" | "md";
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center",
        size === "md" ? "gap-3 px-6 py-14" : "gap-2 px-4 py-8",
        className,
      )}
    >
      <Illustration name={illustration} className={cn(size === "sm" && "[&_svg]:w-28")} />
      <h3 className={cn("font-display text-foreground", size === "md" ? "mt-1 text-3xl" : "text-2xl")}>{title}</h3>
      {description && <p className="max-w-sm text-sm text-muted">{description}</p>}
      {action && <div className="mt-2 flex flex-wrap items-center justify-center gap-2">{action}</div>}
    </div>
  );
}
