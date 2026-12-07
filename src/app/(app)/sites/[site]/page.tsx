import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { requireActor } from "@/server/session";
import { siteDashboard } from "@/server/services/sites";
import { requireSiteAccess } from "@/server/access";
import { EmptyState } from "@/components/app/empty-state";
import { LogoMark } from "@/components/app/logo";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ContentShortcuts } from "@/features/content/content-shortcuts";
import { RefreshSiteButton } from "@/features/sites/refresh-site-button";
import { can } from "@/lib/security/permissions";
import { DeployStatus } from "@/features/shell/deploy-status";
import { entryHref } from "@/lib/routes";
import { formatDateTime, formatRelative, t, tn } from "@/lib/i18n";

/** Raccourcit les descriptions générées (« Page saisonnière (Hiver, Été). ») pour des lignes compactes. */
function shortHint(description?: string) {
  if (!description) return undefined;
  const seasonal = /^Page saisonnière \((.+)\)\.?$/.exec(description);
  if (seasonal) return `Saisons : ${seasonal[1]!.split(",").map((part) => part.trim()).join(" · ")}`;
  if (/^Page commune à toutes les saisons\.?$/.test(description)) return "Identique toute l'année";
  return description;
}

export default async function SiteDashboardPage({ params }: { params: Promise<{ site: string }> }) {
  const actor = await requireActor();
  const { site: slug } = await params;
  const { site, role } = await requireSiteAccess(actor, slug);
  const data = await siteDashboard(actor, slug);
  const liveUrl = site.previewUrl ?? site.url;
  const last = data.recent[0];

  return (
    <div className="mx-auto max-w-6xl pb-16">
      {/* Bandeau : lie-de-vin, B grappe en filigrane, état de publication d'un coup d'œil. */}
      <section
        data-scheme="dark"
        aria-labelledby="site-title"
        className="relative mx-4 mt-4 overflow-hidden rounded-2xl bg-[#1c0d11] bg-[radial-gradient(90%_140%_at_100%_0%,rgb(191_24_24/0.45),transparent_60%),radial-gradient(60%_100%_at_0%_100%,rgb(191_24_24/0.16),transparent_70%)] p-6 text-foreground shadow-md ring-1 ring-white/10 sm:mx-8 sm:p-8"
      >
        <LogoMark size={288} className="pointer-events-none absolute -right-6 -bottom-10 text-white opacity-[0.12]" />
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div className="min-w-0">
            <p className="font-mono text-[10px] tracking-[0.22em] text-[#f4a0a7] uppercase">Planète Bordeaux × Triaina · {t("dashboard.online")}</p>
            <h1 id="site-title" className="mt-2 font-display text-4xl leading-tight tracking-[-0.02em] sm:text-5xl">
              {site.name}
            </h1>
            <p className="mt-1 text-sm text-muted">{(site.url ?? liveUrl)?.replace(/^https?:\/\//, "").replace(/\/$/, "")}</p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <DeployStatus siteSlug={slug} sha={data.head.sha} initial={{ state: data.status.state, url: data.status.url }} />
              <span className="text-sm text-muted" title={formatDateTime(data.head.date)}>
                {t("dashboard.lastPublish")} {formatRelative(data.head.date)}
              </span>
              <span className="inline-flex items-center gap-2 font-mono text-xs text-subtle">
                {site.branch} · {data.head.sha.slice(0, 7)}
                {can(role, "content:write") && (
                  <RefreshSiteButton siteSlug={slug} className="inline-flex items-center gap-1.5 rounded-md border border-white/15 px-2 py-1 font-sans text-xs text-muted hover:bg-white/[0.06] hover:text-foreground">
                    Actualiser
                  </RefreshSiteButton>
                )}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {data.config.content[0] && (
              <Button asChild variant="primary" className="bg-[#bf1818] text-white hover:bg-[#9f1414]">
                <Link href={entryHref(slug, data.config.content[0], { locale: data.config.content[0].type === "file" && data.config.content[0].localized ? data.config.site.default_locale : undefined })}>
                  {data.config.content[0].label} <ArrowRight />
                </Link>
              </Button>
            )}
            {liveUrl && (
              <Button asChild variant="secondary">
                <a href={liveUrl} target="_blank" rel="noreferrer">
                  {t("common.viewSite")} <ArrowUpRight />
                </a>
              </Button>
            )}
          </div>
        </div>
      </section>

      <div className="mt-4 grid gap-4 px-4 sm:px-8 md:grid-cols-2">
        <Card className="relative overflow-hidden p-5 before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:bg-gradient-to-r before:from-[#bf1818] before:to-transparent">
          <p className="text-xs font-medium text-muted">{t("dashboard.lastChange")}</p>
          {last ? (
            <Link href={`/sites/${slug}/historique/${last.sha}`} className="group mt-3 flex items-start gap-3 rounded-md focus-ring" data-focus-ring>
              <Avatar name={last.author.name} size={32} />
              <div className="min-w-0">
                <p className="line-clamp-2 text-sm font-medium group-hover:underline">{last.message.split("\n")[0]}</p>
                <p className="mt-0.5 text-xs text-muted">
                  {last.author.name} · {formatRelative(last.date)}
                </p>
              </div>
            </Link>
          ) : (
            <p className="mt-3 text-sm text-muted">{t("dashboard.emptyRecent")}</p>
          )}
        </Card>
        <Card className="relative overflow-hidden p-5 before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:bg-gradient-to-r before:from-[#bf1818] before:to-transparent">
          <p className="text-xs font-medium text-muted">{t("dashboard.documents")}</p>
          <p className="mt-2 font-display text-4xl leading-none">
            {Object.values(data.counts).reduce((a, b) => a + b, 0)}
          </p>
          <p className="mt-2 text-sm text-muted">
            {[
              tn("dashboard.entries", data.config.content.length),
              data.config.media ? tn("dashboard.medias", data.mediaCount) : null,
              data.config.site.locales.length > 1 ? tn("dashboard.languages", data.config.site.locales.length) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </Card>
      </div>

      <section className="mt-10 px-4 sm:px-8" aria-labelledby="raccourcis">
        <h2 id="raccourcis" className="mb-3 font-mono text-[11px] tracking-[0.18em] text-subtle uppercase">
          {t("dashboard.shortcuts")}
        </h2>
        <ContentShortcuts
          placeholder="Filtrer les contenus…"
          emptyLabel="Aucun contenu ne correspond à cette recherche."
          items={[
            ...data.config.content.map((entry) => ({
              key: entry.name,
              // Tableau de bord : le niveau principal du groupe ; le sous-groupe s'ajoute au texte de la ligne.
              section: entry.group?.split(" / ")[0],
              label: entry.label,
              href: entryHref(slug, entry, { locale: entry.type === "file" && entry.localized ? data.config.site.default_locale : undefined }),
              hint: [entry.group?.split(" / ")[1], shortHint(entry.description) ?? (entry.type === "collection" ? tn("dashboard.items", data.counts[entry.name] ?? 0) : "Fichier unique")]
                .filter(Boolean)
                .join(" · "),
              group: (entry.seasonal ? "seasonal" : entry.type === "collection" ? "collection" : "pages") as "seasonal" | "collection" | "pages",
            })),
            ...(data.config.media ? [{ key: "medias", label: t("nav.media"), href: `/sites/${slug}/medias`, hint: tn("dashboard.medias", data.mediaCount), group: "media" as const }] : []),
          ]}
        />
      </section>

      <section className="mt-10 px-4 sm:px-8" aria-labelledby="recent">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="recent" className="font-mono text-[11px] tracking-[0.18em] text-subtle uppercase">
            {t("dashboard.recent")}
          </h2>
          <Button asChild variant="link" size="sm">
            <Link href={`/sites/${slug}/historique`}>{t("dashboard.seeAll")}</Link>
          </Button>
        </div>
        {data.recent.length === 0 ? (
          <Card>
            <EmptyState size="sm" illustration="history" title="Rien pour l'instant" description={t("dashboard.emptyRecent")} />
          </Card>
        ) : (
          <Card className="divide-y divide-border overflow-hidden">
            {data.recent.map((commit) => (
              <Link
                key={commit.sha}
                href={`/sites/${slug}/historique/${commit.sha}`}
                className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-2/60 focus-ring"
                data-focus-ring
              >
                <Avatar name={commit.author.name} size={28} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{commit.message.split("\n")[0]}</p>
                  <p className="text-xs text-muted">{commit.author.name}</p>
                </div>
                <time className="shrink-0 text-xs text-subtle" dateTime={commit.date} title={formatDateTime(commit.date)}>
                  {formatRelative(commit.date)}
                </time>
              </Link>
            ))}
          </Card>
        )}
      </section>
    </div>
  );
}
