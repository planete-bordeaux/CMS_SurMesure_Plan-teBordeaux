import "server-only";
import { basename, collectionDir, stripExtension } from "@/lib/config/paths";
import type { ContentEntry } from "@/lib/config/schema";
import { decodeText, parseContent, type Data } from "@/lib/content/document";
import { normalizePagePath, previewPagePath } from "@/lib/preview/path";
import { entryHref } from "@/lib/routes";
import { requireSiteAccess, type Actor } from "../access";
import { openSite, type OpenedSite } from "../site-store";

/**
 * Liens de l'aperçu visuel : quelle page de l'éditeur correspond à une adresse du site ?
 * L'index (adresse → écran d'édition) est construit à partir des gabarits « preview »
 * et mis en cache par commit, comme l'index de recherche.
 */

/** Page du site → écran d'édition, langue et fichier de contenu. */
export type PreviewTarget = { href: string; locale?: string; file: string };

const cache = new Map<string, { sha: string; pages: Map<string, PreviewTarget> }>();

/** Le gabarit lit-il un champ du contenu (« {url} ») ou seulement la langue et l'identifiant ? */
const readsFields = (template: string) => /\{(?!locale\}|slug\})[^}]+\}/.test(template);

async function buildIndex(opened: OpenedSite): Promise<Map<string, PreviewTarget>> {
  const { config, access } = opened;
  const siteUrls = [config.site.url, config.site.preview_url, access.site.url, access.site.previewUrl];
  const pages = new Map<string, PreviewTarget>();
  const add = (path: string | null, target: PreviewTarget) => {
    if (!path) return;
    const key = normalizePagePath(path);
    if (!pages.has(key)) pages.set(key, target);
  };
  const valuesOf = (bytes: Uint8Array | undefined, entry: ContentEntry): Data | null => {
    if (!bytes) return null;
    try {
      return parseContent(decodeText(bytes), entry.format).data;
    } catch {
      return null;
    }
  };

  // Les collections d'abord : une page l'emporte sur un fichier commun affiché partout (menu, pied de page).
  const entries = config.content.filter((e) => e.preview).sort((a, b) => Number(a.type === "file") - Number(b.type === "file"));
  for (const entry of entries) {
    const template = entry.preview!;
    for (const locale of entry.localized ? config.site.locales : [undefined]) {
      if (entry.type === "file") {
        const path = entry.localized ? entry.path.replaceAll("{locale}", locale!) : entry.path;
        const values = readsFields(template) ? valuesOf((await opened.store.read(path).catch(() => null))?.bytes, entry) : {};
        if (values) add(previewPagePath(template, values, { locale, siteUrls }), { href: entryHref(access.site.slug, entry, { locale }), locale, file: path });
        continue;
      }
      const files = await opened.store.list(collectionDir(entry, locale)).catch(() => []);
      const docs = readsFields(template) ? await opened.store.readMany(files.map((f) => f.path)) : [];
      files.forEach((file, i) => {
        const slug = stripExtension(basename(file.path));
        const values = readsFields(template) ? valuesOf(docs[i]?.bytes, entry) : {};
        if (values) add(previewPagePath(template, values, { locale, slug, siteUrls }), { href: entryHref(access.site.slug, entry, { locale, slug }), locale, file: file.path });
      });
    }
  }
  return pages;
}

/** Index des pages du site (mis en cache par commit). L'appelant a déjà vérifié les droits. */
export async function previewTargets(opened: OpenedSite): Promise<Map<string, PreviewTarget>> {
  const head = await opened.store.head();
  let index = cache.get(opened.access.site.id);
  if (!index || index.sha !== head.sha) {
    index = { sha: head.sha, pages: await buildIndex(opened) };
    cache.set(opened.access.site.id, index);
  }
  return index.pages;
}

/** Écran d'édition de la page du site à cette adresse, ou null si aucun contenu ne l'affiche. */
export async function resolvePreviewLink(actor: Actor, siteSlug: string, path: string): Promise<string | null> {
  const opened = await openSite(await requireSiteAccess(actor, siteSlug));
  return (await previewTargets(opened)).get(normalizePagePath(path))?.href ?? null;
}
