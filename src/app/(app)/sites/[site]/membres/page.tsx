import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/server/session";
import { requireSiteAccess } from "@/server/access";
import { listMembers } from "@/server/services/members";
import { PageHeader } from "@/components/app/page-header";
import { Card } from "@/components/ui/card";
import { MembersPanel } from "@/features/members/members-panel";
import { ActivityLog } from "@/features/members/activity-log";
import { env } from "@/lib/env";

export const metadata: Metadata = { title: "Membres" };

export default async function MembersPage({ params }: { params: Promise<{ site: string }> }) {
  const actor = await requireActor();
  const { site: slug } = await params;
  const access = await requireSiteAccess(actor, slug, "members:read").catch(() => notFound());
  const data = await listMembers(actor, slug);
  return (
    <div className="mx-auto max-w-6xl pb-16">
      <PageHeader crumbs={[{ label: access.site.name, href: `/sites/${slug}` }, { label: "Membres" }]} title="Membres" description="Qui peut modifier ce site, et ce qui a été fait récemment." />
      <div className="grid gap-8 px-4 sm:px-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <MembersPanel siteSlug={slug} siteName={access.site.name} members={data.members} canManage={data.canManage} passwordMode={env.authMode === "password"} />
        <section aria-labelledby="activity-title">
          <h2 id="activity-title" className="text-base font-semibold">
            Journal d&apos;activité
          </h2>
          <p className="mb-3 text-sm text-muted">Qui a fait quoi, et quand.</p>
          <Card className="max-h-[70vh] overflow-y-auto scrollbar-thin">
            <ActivityLog entries={data.audit} />
          </Card>
        </section>
      </div>
    </div>
  );
}
