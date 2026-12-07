import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requireActor } from "@/server/session";
import { requireSiteAccess } from "@/server/access";
import { openSite } from "@/server/site-store";
import { listCollection } from "@/server/services/content";
import { editorData } from "@/server/services/editor-data";
import { PageHeader } from "@/components/app/page-header";
import { CollectionTable } from "@/features/content/collection-table";
import { EditorScreen } from "@/features/editor/editor-screen";
import { resolveFieldPath } from "@/lib/config/parse";
import { AppError } from "@/server/errors";

type Props = { params: Promise<{ site: string; entry: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const actor = await requireActor();
  const { site, entry } = await params;
  try {
    const opened = await openSite(await requireSiteAccess(actor, site));
    return { title: opened.config.content.find((e) => e.name === entry)?.label };
  } catch {
    return {};
  }
}

export default async function EntryPage({ params }: Props) {
  const actor = await requireActor();
  const { site: siteSlug, entry: entryName } = await params;
  const access = await requireSiteAccess(actor, siteSlug).catch(() => notFound());
  const opened = await openSite(access);
  const entry = opened.config.content.find((e) => e.name === entryName);
  if (!entry) notFound();

  // Fichier unique : on ouvre directement l'éditeur (dans la langue par défaut s'il est multilingue).
  if (entry.type === "file") {
    if (entry.localized) redirect(`/sites/${siteSlug}/contenu/${entry.name}/${opened.config.site.default_locale}`);
    try {
      const data = await editorData(actor, siteSlug, entry.name, []);
      return <EditorScreen data={data} />;
    } catch (error) {
      if (error instanceof AppError && error.code === "not_found") notFound();
      throw error;
    }
  }

  const { rows, locales, canWrite } = await listCollection(actor, siteSlug, entryName);
  const columns = entry.view.columns.map((path) => {
    const field = resolveFieldPath(entry.fields, path);
    return { path, label: field?.label ?? path, type: field?.type ?? "string" };
  });

  return (
    <div className="mx-auto max-w-6xl pb-16">
      <PageHeader
        crumbs={[{ label: access.site.name, href: `/sites/${siteSlug}` }, { label: entry.label }]}
        title={entry.label}
        description={entry.description}
      />
      <div className="px-4 sm:px-8">
        <CollectionTable
          siteSlug={siteSlug}
          entry={{ name: entry.name, label: entry.label, localized: entry.localized, create: entry.create, sort: entry.view.sort, order: entry.view.order }}
          rows={rows}
          locales={locales}
          defaultLocale={opened.config.site.default_locale}
          columns={columns}
          canWrite={canWrite}
        />
      </div>
    </div>
  );
}
