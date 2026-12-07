import { Suspense } from "react";
import Link from "next/link";
import { SiteAvatar } from "@/components/app/site-avatar";
import { StatusBadge } from "@/components/app/status-badge";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import type { SiteAccess } from "@/server/access";
import { refreshSiteHead } from "@/server/services/sites";
import { seasonBadge } from "@/server/services/seasons";
import { SeasonBadge } from "@/components/app/season-badge";
import { ROLE_LABELS, can } from "@/lib/security/permissions";
import { SiteCardMenu } from "./site-card-menu";
import { formatRelative, t } from "@/lib/i18n";

function hostOf(url: string | null) {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

async function SiteCardMeta({ access }: { access: SiteAccess }) {
  const site = await refreshSiteHead(access.site);
  const season = await seasonBadge(access);
  return (
    <>
      <p className="truncate text-xs text-muted">
        {site.headAt
          ? t("home.modifiedBy", { when: formatRelative(site.headAt), who: site.headAuthor ?? "?" })
          : t("home.neverModified")}
      </p>
      <div className="mt-4 flex items-center justify-between gap-2 border-t border-border pt-3">
        <span className="flex items-center gap-2">
          <StatusBadge state={site.deployState ?? "unknown"} />
          {season && <SeasonBadge season={season} />}
        </span>
        {!access.viaAgency && <Badge variant="outline">{ROLE_LABELS[access.role]}</Badge>}
      </div>
    </>
  );
}

function SiteCardMetaSkeleton() {
  return (
    <>
      <Skeleton className="h-3.5 w-44" />
      <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
        <Skeleton className="h-6 w-24 rounded-full" />
      </div>
    </>
  );
}

export function SiteCard({ access }: { access: SiteAccess }) {
  const { site } = access;
  const canDelete = can(access.role, "org:manage");
  return (
    <div className="group relative h-full">
      <Link
        href={`/sites/${site.slug}`}
        data-focus-ring
        className="relative flex h-full flex-col overflow-hidden rounded-xl border border-border bg-surface p-4 shadow-xs transition-[box-shadow,transform,border-color] duration-200 ease-out before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:origin-left before:scale-x-0 before:bg-gradient-to-r before:from-[#bf1818] before:to-transparent before:transition-transform before:duration-300 focus-ring hover:-translate-y-0.5 hover:border-[#bf1818]/40 hover:shadow-md hover:before:scale-x-100"
      >
        <div className="mb-4 flex items-start gap-3">
          <SiteAvatar site={site} size={40} />
          <div className="min-w-0 flex-1 pr-7">
            <h2 className="truncate text-md font-semibold tracking-[-0.01em]">{site.name}</h2>
            <p className="truncate text-sm text-muted">{hostOf(site.url) ?? site.slug}</p>
          </div>
        </div>
        <Suspense fallback={<SiteCardMetaSkeleton />}>
          <SiteCardMeta access={access} />
        </Suspense>
      </Link>
      {canDelete && <SiteCardMenu slug={site.slug} name={site.name} />}
    </div>
  );
}
