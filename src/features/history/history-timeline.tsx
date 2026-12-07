"use client";

import * as React from "react";
import Link from "next/link";
import { FileText, Image as ImageIcon } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { moreHistoryAction } from "@/server/actions/history";
import type { DescribedPath } from "@/server/services/history";
import type { CommitSummary } from "@/lib/store/types";
import { formatDateTime, LOCALE } from "@/lib/i18n";

export type TimelineCommit = Omit<CommitSummary, "files"> & { files: DescribedPath[] };

function dayLabel(date: Date, now = new Date()) {
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(now) - start(date)) / 86_400_000);
  if (days === 0) return "Aujourd'hui";
  if (days === 1) return "Hier";
  return new Intl.DateTimeFormat(LOCALE, { weekday: "long", day: "numeric", month: "long", year: date.getFullYear() === now.getFullYear() ? undefined : "numeric" }).format(date);
}

const time = (iso: string) => new Intl.DateTimeFormat(LOCALE, { hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

export function HistoryTimeline({
  siteSlug,
  initial,
  hasMore: initialHasMore,
  fileFilter,
}: {
  siteSlug: string;
  initial: TimelineCommit[];
  hasMore: boolean;
  fileFilter?: string;
}) {
  const [commits, setCommits] = React.useState(initial);
  const [hasMore, setHasMore] = React.useState(initialHasMore);
  const [loading, setLoading] = React.useState(false);

  const loadMore = async () => {
    setLoading(true);
    const result = await moreHistoryAction(siteSlug, commits.length);
    setLoading(false);
    if (result.ok) {
      setCommits((prev) => [...prev, ...(result.data.commits as TimelineCommit[])]);
      setHasMore(result.data.hasMore);
    }
  };

  const groups: Array<{ label: string; items: TimelineCommit[] }> = [];
  for (const commit of commits) {
    const label = dayLabel(new Date(commit.date));
    const last = groups[groups.length - 1];
    if (last?.label === label) last.items.push(commit);
    else groups.push({ label, items: [commit] });
  }

  return (
    <div className="space-y-8">
      {groups.map((group) => (
        <section key={group.label} aria-label={group.label}>
          <h2 className="mb-3 text-sm font-medium text-muted first-letter:uppercase">{group.label}</h2>
          <ol className="relative space-y-1 before:absolute before:top-5 before:bottom-5 before:left-[23px] before:w-px before:bg-border">
            {group.items.map((commit) => (
              <li key={commit.sha}>
                <Link
                  href={`/sites/${siteSlug}/historique/${commit.sha}${fileFilter ? `?fichier=${encodeURIComponent(fileFilter)}` : ""}`}
                  data-focus-ring
                  className="group relative flex gap-3.5 rounded-xl p-2.5 transition-colors hover:bg-surface focus-ring"
                >
                  <Avatar name={commit.author.name} size={28} className="mt-0.5 ring-4 ring-background group-hover:ring-surface" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="truncate text-sm font-medium">{commit.message.split("\n")[0]}</p>
                      <time className="shrink-0 text-xs text-subtle tabular-nums" dateTime={commit.date} title={formatDateTime(commit.date)}>
                        {time(commit.date)}
                      </time>
                    </div>
                    <p className="text-xs text-muted">{commit.author.name}</p>
                    {commit.files.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {commit.files.slice(0, 6).map((file) => (
                          <span
                            key={file.path}
                            className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-surface-2 px-2 py-0.5 text-xs text-muted ring-1 ring-border ring-inset"
                          >
                            {file.kind === "media" ? <ImageIcon className="size-3" /> : <FileText className="size-3" />}
                            <span className="truncate">
                              {file.kind === "entry" && file.entryLabel !== file.label ? `${file.entryLabel} › ` : ""}
                              {file.label}
                            </span>
                            {file.locale && <span className="uppercase">{file.locale}</span>}
                          </span>
                        ))}
                        {commit.files.length > 6 && <Badge variant="outline">+{commit.files.length - 6}</Badge>}
                      </div>
                    )}
                  </div>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      ))}
      {hasMore && !fileFilter && (
        <div className="flex justify-center">
          <Button onClick={loadMore} loading={loading}>
            Charger les modifications plus anciennes
          </Button>
        </div>
      )}
    </div>
  );
}
