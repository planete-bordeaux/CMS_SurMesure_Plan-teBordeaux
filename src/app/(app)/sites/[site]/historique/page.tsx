import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { X } from "lucide-react";
import { requireActor } from "@/server/session";
import { requireSiteAccess } from "@/server/access";
import { fileHistory, siteHistory } from "@/server/services/history";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/app/empty-state";
import { Button } from "@/components/ui/button";
import { HistoryTimeline, type TimelineCommit } from "@/features/history/history-timeline";

export const metadata: Metadata = { title: "Historique" };

export default async function HistoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ site: string }>;
  searchParams: Promise<{ fichier?: string }>;
}) {
  const actor = await requireActor();
  const { site: slug } = await params;
  const { fichier } = await searchParams;
  const access = await requireSiteAccess(actor, slug).catch(() => notFound());

  let commits: TimelineCommit[];
  let hasMore = false;
  if (fichier) {
    const list = await fileHistory(actor, slug, fichier, 100).catch(() => notFound());
    commits = list.map((c) => ({ ...c, files: [] }));
  } else {
    const result = await siteHistory(actor, slug);
    commits = result.commits;
    hasMore = result.hasMore;
  }

  return (
    <div className="mx-auto max-w-3xl pb-16">
      <PageHeader
        crumbs={[{ label: access.site.name, href: `/sites/${slug}` }, { label: "Historique" }]}
        title="Historique"
        description="Chaque enregistrement est conservé. Ouvrez une modification pour voir le détail et, si besoin, restaurer une version."
      />
      <div className="px-4 sm:px-8">
        {fichier && (
          <div className="mb-6 flex items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 text-sm">
            <span className="text-muted">Fichier :</span>
            <code className="min-w-0 flex-1 truncate font-mono text-xs">{fichier}</code>
            <Button asChild size="icon-sm" variant="ghost" aria-label="Voir tout l'historique">
              <Link href={`/sites/${slug}/historique`}>
                <X />
              </Link>
            </Button>
          </div>
        )}
        {commits.length === 0 ? (
          <EmptyState illustration="history" title="Aucune modification" description="L'historique apparaîtra dès le premier enregistrement." />
        ) : (
          <HistoryTimeline siteSlug={slug} initial={commits} hasMore={hasMore} fileFilter={fichier} />
        )}
      </div>
    </div>
  );
}
