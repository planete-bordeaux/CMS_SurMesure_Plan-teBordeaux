import { can } from "@/lib/security/permissions";
import type { editorData } from "@/server/services/editor-data";
import { DocumentEditor } from "./document-editor";

/** Écran d'édition (serveur) : prépare les données sérialisables pour l'éditeur (client). */
export function EditorScreen({ data }: { data: Awaited<ReturnType<typeof editorData>> }) {
  const { site, role, config, entry, document, preview, seasonNow } = data;
  return (
    <DocumentEditor
      siteSlug={site.slug}
      siteName={site.name}
      siteUrl={site.previewUrl ?? site.url}
      seoUrl={config.site.url ?? site.url}
      entry={entry}
      media={config.media}
      document={document}
      canDelete={entry.type === "collection" && entry.delete && can(role, "content:write")}
      preview={preview}
      seasons={entry.seasonal ? (config.seasons ?? null) : null}
      seasonNow={seasonNow}
    />
  );
}
