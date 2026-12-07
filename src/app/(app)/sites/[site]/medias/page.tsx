import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/server/session";
import { requireSiteAccess } from "@/server/access";
import { listMedia } from "@/server/services/media";
import { PageHeader } from "@/components/app/page-header";
import { MediaLibrary } from "@/features/media/media-library";
import { tn } from "@/lib/i18n";

export const metadata: Metadata = { title: "Médias" };

export default async function MediaPage({ params }: { params: Promise<{ site: string }> }) {
  const actor = await requireActor();
  const { site: slug } = await params;
  const access = await requireSiteAccess(actor, slug).catch(() => notFound());
  const library = await listMedia(actor, slug, { withUsage: false }).catch(() => notFound());
  return (
    <div className="mx-auto max-w-7xl pb-16">
      <PageHeader
        crumbs={[{ label: access.site.name, href: `/sites/${slug}` }, { label: "Médias" }]}
        title="Médias"
        description={`${tn("dashboard.medias", library.items.length)} · Images optimisées automatiquement en WebP · ${library.config.maxSizeMb} Mo maximum`}
      />
      <div className="px-4 sm:px-8">
        <MediaLibrary siteSlug={slug} items={library.items} config={{ maxSizeMb: library.config.maxSizeMb, accept: library.config.accept }} canWrite={library.canWrite} />
      </div>
    </div>
  );
}
