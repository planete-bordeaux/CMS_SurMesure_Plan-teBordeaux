"use client";

import * as React from "react";
import Link from "next/link";
import { History as HistoryIcon, Monitor, Smartphone } from "lucide-react";
import type { CommitSummary } from "@/lib/store/types";
import { Avatar } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fileHistoryAction } from "@/server/actions/history";
import { formatDateTime, formatRelative, t } from "@/lib/i18n";
import { GooglePreview, SocialPreview } from "./previews";

export type PreviewData = {
  title: string;
  description: string;
  image: string | null;
  url: string;
  siteName: string;
} | null;

function FileHistory({ siteSlug, path, refreshKey }: { siteSlug: string; path: string; refreshKey: string | null }) {
  const [commits, setCommits] = React.useState<CommitSummary[] | null>(null);
  React.useEffect(() => {
    let cancelled = false;
    setCommits(null);
    fileHistoryAction(siteSlug, path).then((result) => {
      if (!cancelled) setCommits(result.ok ? result.data : []);
    });
    return () => {
      cancelled = true;
    };
  }, [siteSlug, path, refreshKey]);

  if (!commits) {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex gap-3">
            <Skeleton className="size-7 rounded-full" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-3.5 w-4/5" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (commits.length === 0) return <p className="text-sm text-muted">{t("editor.noHistory")}</p>;

  return (
    <ol className="relative space-y-1 before:absolute before:top-3 before:bottom-3 before:left-[13px] before:w-px before:bg-border">
      {commits.map((commit, i) => (
        <li key={commit.sha}>
          <Link
            href={`/sites/${siteSlug}/historique/${commit.sha}?fichier=${encodeURIComponent(path)}`}
            className="relative flex gap-3 rounded-lg p-1.5 transition-colors hover:bg-surface-2 focus-ring"
            data-focus-ring
          >
            <Avatar name={commit.author.name} size={26} className="ring-2 ring-background" />
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 text-sm">{commit.message.split("\n")[0]}</span>
              <span className="text-xs text-muted" title={formatDateTime(commit.date)}>
                {commit.author.name} · {formatRelative(commit.date)}
                {i === 0 && " · version actuelle"}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ol>
  );
}

/** Panneau de droite : aperçu Google, aperçu de partage, historique du fichier. */
export function EditorPanel({
  siteSlug,
  path,
  preview,
  refreshKey,
}: {
  siteSlug: string;
  path: string;
  preview: PreviewData;
  refreshKey: string | null;
}) {
  const [device, setDevice] = React.useState<"desktop" | "mobile">("desktop");
  return (
    <Tabs defaultValue={preview ? "preview" : "history"} className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <TabsList>
          {preview && <TabsTrigger value="preview">{t("editor.preview")}</TabsTrigger>}
          <TabsTrigger value="history">
            <HistoryIcon /> {t("nav.history")}
          </TabsTrigger>
        </TabsList>
      </div>
      {preview && (
        <TabsContent value="preview" className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4 scrollbar-thin">
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-medium text-muted">{t("editor.googlePreview")}</h3>
              <div role="radiogroup" aria-label="Appareil" className="flex gap-0.5 rounded-md bg-surface-2 p-0.5">
                {(
                  [
                    ["desktop", Monitor, t("editor.desktop")],
                    ["mobile", Smartphone, t("editor.mobile")],
                  ] as const
                ).map(([value, Icon, label]) => (
                  <button
                    key={value}
                    role="radio"
                    aria-checked={device === value}
                    aria-label={label}
                    title={label}
                    onClick={() => setDevice(value)}
                    className="grid size-6 place-items-center rounded text-muted transition-colors aria-checked:bg-surface aria-checked:text-foreground aria-checked:shadow-xs"
                  >
                    <Icon className="size-3.5" />
                  </button>
                ))}
              </div>
            </div>
            <GooglePreview title={preview.title} description={preview.description} url={preview.url} siteName={preview.siteName} device={device} />
          </section>
          <section className="space-y-2.5">
            <h3 className="text-xs font-medium text-muted">{t("editor.socialPreview")}</h3>
            <SocialPreview title={preview.title} description={preview.description} url={preview.url} image={preview.image} />
          </section>
        </TabsContent>
      )}
      <TabsContent value="history" className="min-h-0 flex-1 overflow-y-auto p-3 scrollbar-thin">
        <FileHistory siteSlug={siteSlug} path={path} refreshKey={refreshKey} />
      </TabsContent>
    </Tabs>
  );
}
