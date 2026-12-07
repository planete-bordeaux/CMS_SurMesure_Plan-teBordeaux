import { AlertTriangle, CircleAlert } from "lucide-react";
import type { ConfigIssue } from "@/lib/config/parse";
import { cn } from "@/lib/utils";

/** Rapport lisible des erreurs de configuration (ligne, emplacement, message). */
export function ConfigReport({ issues, warnings = [], className }: { issues: ConfigIssue[]; warnings?: ConfigIssue[]; className?: string }) {
  const all = [...issues, ...warnings];
  if (all.length === 0) return null;
  return (
    <ul className={cn("divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface", className)}>
      {all.map((issue, i) => (
        <li key={i} data-line={issue.line} className={cn("flex gap-3 px-4 py-3", issue.line && "cursor-pointer hover:bg-surface-2/60")}>
          {issue.severity === "error" ? (
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-label="Erreur" />
          ) : (
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-label="Avertissement" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-sm">{issue.message}</p>
            <p className="mt-0.5 font-mono text-xs text-muted">
              {issue.line ? `ligne ${issue.line}${issue.column ? `:${issue.column}` : ""} · ` : ""}
              {issue.where}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
