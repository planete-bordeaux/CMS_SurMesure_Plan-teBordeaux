import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, FileText, Image as ImageIcon, Minus, Plus } from "lucide-react";
import { requireActor } from "@/server/session";
import { requireSiteAccess } from "@/server/access";
import { commitDiff } from "@/server/services/history";
import { PageHeader } from "@/components/app/page-header";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/app/empty-state";
import { DeployStatus } from "@/features/shell/deploy-status";
import { RestoreButton } from "@/features/history/restore-button";
import { WordDiff } from "@/features/history/word-diff";
import { mediaUrl } from "@/lib/media-url";
import { formatDate, formatDateTime } from "@/lib/i18n";

export const metadata: Metadata = { title: "Détail d'une modification" };

const STATUS = {
  added: { label: "Ajouté", variant: "success" as const },
  modified: { label: "Modifié", variant: "accent" as const },
  removed: { label: "Supprimé", variant: "danger" as const },
  renamed: { label: "Renommé", variant: "neutral" as const },
};

export default async function CommitPage({
  params,
  searchParams,
}: {
  params: Promise<{ site: string; sha: string }>;
  searchParams: Promise<{ fichier?: string }>;
}) {
  const actor = await requireActor();
  const { site: slug, sha } = await params;
  const { fichier } = await searchParams;
  const access = await requireSiteAccess(actor, slug).catch(() => notFound());
  const data = await commitDiff(actor, slug, sha, fichier).catch(() => notFound());
  const { commit, diffs } = data;

  return (
    <div className="mx-auto max-w-3xl pb-16">
      <PageHeader
        crumbs={[
          { label: access.site.name, href: `/sites/${slug}` },
          { label: "Historique", href: `/sites/${slug}/historique${fichier ? `?fichier=${encodeURIComponent(fichier)}` : ""}` },
          { label: commit.sha.slice(0, 7) },
        ]}
        title={commit.message.split("\n")[0]}
      />
      <div className="space-y-6 px-4 sm:px-8">
        <Card className="flex flex-wrap items-center gap-3 p-4">
          <Avatar name={commit.author.name} size={36} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{commit.author.name}</p>
            <p className="text-xs text-muted">
              {formatDateTime(commit.date)} · <span className="font-mono">{commit.sha.slice(0, 7)}</span>
            </p>
          </div>
          <DeployStatus siteSlug={slug} sha={commit.sha} />
        </Card>

        {diffs.length === 0 && (
          <Card>
            <EmptyState size="sm" illustration="history" title="Rien à afficher" description="Cette modification ne concerne pas de contenu éditable." />
          </Card>
        )}

        {diffs.map((diff) => (
          <Card key={diff.file.path} className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
              {diff.file.kind === "media" ? <ImageIcon className="size-4 text-subtle" /> : <FileText className="size-4 text-subtle" />}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {diff.file.kind === "entry" && diff.file.entryLabel !== diff.title ? <span className="text-muted">{diff.file.entryLabel} › </span> : null}
                  {diff.title}
                  {diff.file.locale && <span className="ml-1.5 text-xs text-subtle uppercase">{diff.file.locale}</span>}
                </p>
              </div>
              <Badge variant={STATUS[diff.file.status].variant}>{STATUS[diff.file.status].label}</Badge>
            </div>

            {diff.file.kind === "media" ? (
              <div className="flex items-center gap-4 p-4">
                {diff.file.status !== "removed" && /\.(webp|png|jpe?g|gif|avif|svg)$/i.test(diff.file.path) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={mediaUrl(slug, diff.file.path, commit.sha)} alt="" className="h-20 w-28 rounded-md object-cover ring-1 ring-border" />
                ) : (
                  <span className="grid h-20 w-28 place-items-center rounded-md bg-surface-2 text-subtle ring-1 ring-border">
                    <ImageIcon className="size-5" />
                  </span>
                )}
                <code className="min-w-0 truncate font-mono text-xs text-muted">{diff.file.path}</code>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {diff.changes.length === 0 && (
                  <p className="px-4 py-3 text-sm text-muted">
                    {diff.otherChanges ? "Modifications techniques (champs non éditables depuis le CMS)." : diff.file.status === "added" ? "Nouveau contenu." : "Aucune différence visible."}
                  </p>
                )}
                {diff.changes.map((change, i) => (
                  <div key={i} className="space-y-2 px-4 py-3.5">
                    <p className="flex items-center gap-1.5 text-xs font-medium text-muted">
                      {change.kind === "added" ? <Plus className="size-3 text-success" /> : change.kind === "removed" ? <Minus className="size-3 text-danger" /> : null}
                      {change.labels.join(" › ")}
                    </p>
                    {change.fieldType === "image" || change.fieldType === "color" || change.fieldType === "boolean" || change.fieldType === "number" || change.fieldType === "date" || change.fieldType === "select" ? (
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="rounded-md bg-danger-soft px-2 py-0.5 text-danger line-through decoration-danger/50">{change.beforeText || "(vide)"}</span>
                        <ArrowRight className="size-3.5 text-subtle" />
                        <span className="rounded-md bg-success-soft px-2 py-0.5 text-success">{change.afterText || "(vide)"}</span>
                      </div>
                    ) : (
                      <WordDiff before={change.beforeText} after={change.afterText} />
                    )}
                  </div>
                ))}
              </div>
            )}

            {diff.file.kind === "entry" && (
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-surface-2/40 px-4 py-2.5">
                {diff.file.href && diff.file.status !== "removed" && (
                  <Button asChild size="sm" variant="ghost">
                    <Link href={diff.file.href}>Ouvrir le contenu</Link>
                  </Button>
                )}
                {diff.isCurrent && <Badge variant="success">Version actuelle</Badge>}
                {data.canRestore && diff.undoable && commit.parent && (
                  <RestoreButton siteSlug={slug} sha={commit.parent} path={diff.file.path} label={diff.title} date={data.parentDate ? formatDate(data.parentDate) : "précédente"} undo />
                )}
                {data.canRestore && diff.restorable && (
                  <RestoreButton siteSlug={slug} sha={commit.sha} path={diff.file.path} label={diff.title} date={formatDate(commit.date)} />
                )}
              </div>
            )}
          </Card>
        ))}
      </div>
    </div>
  );
}
