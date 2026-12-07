import { ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";

export type DeployState = "pending" | "success" | "failure" | "unknown" | "none";

const tones: Record<DeployState, { dot: string; text: string; label: () => string }> = {
  pending: { dot: "bg-warning animate-pulse-dot", text: "text-warning", label: () => t("status.pending") },
  success: { dot: "bg-success", text: "text-success", label: () => t("status.success") },
  failure: { dot: "bg-danger", text: "text-danger", label: () => t("status.failure") },
  unknown: { dot: "bg-subtle", text: "text-muted", label: () => t("status.unknown") },
  none: { dot: "bg-subtle", text: "text-muted", label: () => t("status.none") },
};

/** Badge du statut de publication (« Publication en cours… », « En ligne », « Échec »). */
export function StatusBadge({
  state,
  url,
  className,
  compact = false,
}: {
  state: DeployState;
  url?: string | null;
  className?: string;
  compact?: boolean;
}) {
  const tone = tones[state];
  const content = (
    <>
      <span className={cn("size-1.5 shrink-0 rounded-full", tone.dot)} aria-hidden />
      <span className={cn(compact && "sr-only")}>{tone.label()}</span>
      {url && !compact && <ExternalLink className="size-3 opacity-60" aria-hidden />}
    </>
  );
  const classes = cn(
    "inline-flex h-6 items-center gap-1.5 rounded-full bg-surface px-2 text-xs font-medium ring-1 ring-border ring-inset",
    tone.text,
    compact && "size-6 justify-center px-0",
    className,
  );
  if (url) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className={cn(classes, "transition-colors hover:bg-surface-2 focus-ring")}
        data-focus-ring
        title={`${tone.label()} — ${t("status.viewDeployment")}`}
        role="status"
      >
        {content}
      </a>
    );
  }
  return (
    <span className={classes} role="status" title={compact ? tone.label() : undefined}>
      {content}
    </span>
  );
}
