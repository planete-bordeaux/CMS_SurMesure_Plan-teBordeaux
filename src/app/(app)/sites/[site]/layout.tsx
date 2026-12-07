import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/server/session";
import { getSiteAccess } from "@/server/access";
import { openSite } from "@/server/site-store";
import { seasonBadgeOf } from "@/server/services/seasons";
import { AppError } from "@/server/errors";
import { SiteShell } from "@/features/shell/site-shell";
import { ConfigErrorScreen } from "@/features/sites/config-error";
import { accentTokens } from "@/lib/color";
import { env } from "@/lib/env";
import { can, isAgencyRole } from "@/lib/security/permissions";
import type { ConfigIssue } from "@/lib/config/parse";
import type { SidebarEntry } from "@/features/shell/site-sidebar";
import type { SeasonBadgeData } from "@/components/app/season-badge";

export async function generateMetadata({ params }: { params: Promise<{ site: string }> }): Promise<Metadata> {
  const actor = await requireActor();
  const access = await getSiteAccess(actor, (await params).site);
  return access ? { title: { default: access.site.name, template: `%s · ${access.site.name}` } } : {};
}

export default async function SiteLayout({ children, params }: { children: React.ReactNode; params: Promise<{ site: string }> }) {
  const actor = await requireActor();
  const access = await getSiteAccess(actor, (await params).site);
  if (!access) notFound();
  const { site, role } = access;

  let entries: SidebarEntry[] = [];
  let hasMedia = false;
  let seasons: { badge: SeasonBadgeData | null } | undefined;
  let configError: { issues: ConfigIssue[]; message: string } | null = null;
  try {
    const opened = await openSite(access);
    entries = opened.config.content.map((e) => ({ name: e.name, label: e.label, type: e.type, group: e.group, href: `/sites/${site.slug}/contenu/${e.name}` }));
    hasMedia = Boolean(opened.config.media);
    // Module « Saisons » : entrée de navigation et badge, seulement si le site le déclare.
    if (opened.config.seasons) seasons = { badge: await seasonBadgeOf(opened) };
  } catch (error) {
    if (error instanceof AppError) configError = { message: error.message, issues: (error.details as ConfigIssue[]) ?? [] };
    else throw error;
  }

  const style = accentTokens(site.accentColor) as unknown as React.CSSProperties;

  return (
    <SiteShell
      style={style}
      site={{ slug: site.slug, name: site.name, url: site.url, previewUrl: site.previewUrl, logoUrl: site.logoUrl, accentColor: site.accentColor }}
      entries={entries}
      role={role}
      canManage={can(role, "members:manage")}
      hasMedia={hasMedia}
      seasons={seasons}
      assistant={Boolean(env.assistant.apiKey) && !configError}
    >
      {configError ? <ConfigErrorScreen message={configError.message} issues={configError.issues} agency={isAgencyRole(role)} siteSlug={site.slug} /> : children}
    </SiteShell>
  );
}
