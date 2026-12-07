"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { refreshSiteAction } from "@/server/actions/settings";
import { cn } from "@/lib/utils";
import { formatRelative } from "@/lib/i18n";

/**
 * « Actualiser » : relit le dépôt (branche suivie, dernier commit, état de publication) et recharge la
 * configuration du site. À utiliser quand le dépôt a changé hors du CMS.
 */
export function RefreshSiteButton({ siteSlug, className, children, onDone }: { siteSlug: string; className?: string; children?: React.ReactNode; onDone?: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);

  const refresh = async () => {
    setBusy(true);
    const result = await refreshSiteAction(siteSlug);
    setBusy(false);
    if (!result.ok) {
      toast.error("Actualisation impossible", { description: result.error });
      return;
    }
    const d = result.data;
    if (!d.configFound) toast.error("triaina.config.yml est introuvable sur la branche « " + d.branch + " »");
    else if (d.configErrors) toast.error(`La configuration contient ${d.configErrors} erreur${d.configErrors > 1 ? "s" : ""}`, { description: `Branche ${d.branch}` });
    else
      toast.success(`À jour · branche ${d.branch}`, {
        description: [d.sha ? `commit ${d.sha.slice(0, 7)}` : null, d.date ? formatRelative(d.date) : null, d.entries !== null ? `${d.entries} contenus` : null, d.configWarnings ? `${d.configWarnings} avertissement${d.configWarnings > 1 ? "s" : ""}` : null]
          .filter(Boolean)
          .join(" · "),
      });
    router.refresh();
    onDone?.();
  };

  return (
    <button
      type="button"
      onClick={refresh}
      disabled={busy}
      aria-busy={busy}
      data-focus-ring
      className={cn("focus-ring disabled:opacity-70", className)}
    >
      <RefreshCw className={cn("size-4", busy && "animate-spin")} />
      {children}
    </button>
  );
}
