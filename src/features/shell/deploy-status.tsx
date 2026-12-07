"use client";

import * as React from "react";
import { StatusBadge, type DeployState } from "@/components/app/status-badge";

type Status = { state: DeployState; url?: string | null; sha?: string };

/**
 * Suit le statut de publication d'un commit : interroge le serveur toutes les
 * 4 secondes tant que la publication est en cours, puis s'arrête.
 */
export function useDeployStatus(siteSlug: string, sha: string | null | undefined, initial?: Status) {
  const [status, setStatus] = React.useState<Status | undefined>(initial);

  React.useEffect(() => {
    setStatus(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sha]);

  React.useEffect(() => {
    if (!sha) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    let attempts = 0;
    const poll = async () => {
      try {
        const response = await fetch(`/api/sites/${siteSlug}/statut?sha=${sha}`, { cache: "no-store" });
        if (response.ok && !stop) {
          const next = (await response.json()) as Status;
          setStatus(next);
          if (next.state !== "pending" && next.state !== "unknown") return;
          // Statut inconnu : l'hébergeur n'a peut-être pas encore vu le commit.
          if (next.state === "unknown" && attempts > 10) return;
        }
      } catch {}
      attempts++;
      if (!stop) timer = setTimeout(poll, attempts < 3 ? 2000 : 4000);
    };
    if (!initial || initial.state === "pending" || initial.state === "unknown") void poll();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteSlug, sha]);

  return status;
}

export function DeployStatus({
  siteSlug,
  sha,
  initial,
  className,
  compact,
}: {
  siteSlug: string;
  sha: string | null | undefined;
  initial?: Status;
  className?: string;
  compact?: boolean;
}) {
  const status = useDeployStatus(siteSlug, sha, initial);
  return <StatusBadge state={status?.state ?? "unknown"} url={status?.url} className={className} compact={compact} />;
}
