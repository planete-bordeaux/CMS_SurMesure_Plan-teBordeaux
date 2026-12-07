import "server-only";
import { entryFilePath } from "@/lib/config/paths";
import { alternateLinks, normalizePagePath, previewPagePath } from "@/lib/preview/path";
import { previewOrigin } from "@/lib/preview/origin";
import type { ContentEntry, SiteConfig } from "@/lib/config/schema";
import { requireSiteAccess, type Actor } from "../access";
import { openSite } from "../site-store";
import { getDocument } from "./content";
import { notFound } from "../errors";
import { previewAvailable, previewTokenExpiry, readPreviewPage, signPreviewToken } from "./preview";
import { previewTargets } from "./preview-links";
import { seasonBadgeOf } from "./seasons";

/** Tout ce dont l'écran d'édition a besoin, en un appel. */
export async function editorData(actor: Actor, siteSlug: string, entryName: string, parts: string[]) {
  const access = await requireSiteAccess(actor, siteSlug);
  const opened = await openSite(access);
  const entry = opened.config.content.find((e) => e.name === entryName);
  if (!entry) throw notFound("Ce contenu");

  let locale: string | undefined;
  let slug: string | undefined;
  if (entry.type === "collection") {
    [locale, slug] = entry.localized ? [parts[0], parts[1]] : [undefined, parts[0]];
    if (!slug || parts.length !== (entry.localized ? 2 : 1)) throw notFound("Ce contenu");
  } else {
    locale = entry.localized ? parts[0] : undefined;
    if (parts.length !== (entry.localized ? 1 : 0)) throw notFound("Ce contenu");
  }
  if (entry.localized && (!locale || !opened.config.site.locales.includes(locale))) throw notFound("Cette langue");

  let path: string;
  try {
    path = entryFilePath(entry, { locale, slug });
  } catch {
    throw notFound("Ce contenu");
  }
  const document = await getDocument(actor, siteSlug, path);

  // Aperçu visuel : adresse de la page sur le site, servie par le CMS avec un jeton signé.
  let preview: { src: string; prefix: string; base: string; pagePath: string; expiresAt: number } | null = null;
  if (entry.preview && previewAvailable(access.site, opened.config)) {
    const pagePath = previewPagePath(entry.preview, document.values as Record<string, unknown>, {
      locale,
      slug,
      siteUrls: [opened.config.site.url, opened.config.site.preview_url, access.site.url, access.site.previewUrl],
    });
    if (pagePath) {
      const now = Date.now();
      const prefix = `/apercu/${signPreviewToken(access.site.slug, actor.id, now)}`;
      let encoded = pagePath;
      try {
        encoded = encodeURI(decodeURI(pagePath));
      } catch {
        // Chemin déjà encodé de façon inhabituelle : on le garde tel quel.
      }
      // Sans « / » final : Next redirigerait (le serveur d'aperçu retrouve lui-même le index.html).
      preview = {
        prefix,
        base: `${previewOrigin()}${prefix}`,
        pagePath,
        src: `${previewOrigin()}${prefix}${encoded.replace(/\/+$/, "")}`,
        expiresAt: previewTokenExpiry(now),
      };

      // Traductions à l'adresse traduite (ex. /fr/evenements-groupes ↔ /events-groups) :
      // on suit les liens hreflang de la page, retrouvés dans l'index des pages du site.
      if (document.translations.some((tr) => !tr.exists)) {
        const html = await readPreviewPage(opened, pagePath).catch(() => null);
        if (html) {
          const targets = await previewTargets(opened);
          for (const alternate of alternateLinks(html)) {
            const target = targets.get(normalizePagePath(alternate.path));
            const translation = target && document.translations.find((tr) => tr.locale === target.locale && !tr.exists);
            if (target && translation) Object.assign(translation, { exists: true, path: target.file, href: target.href });
          }
        }
      }
    }
  }
  // Saison affichée aujourd'hui sur le site : l'aperçu la montre quand il ne sait pas en afficher une autre.
  const seasonNow = entry.seasonal && opened.config.seasons ? ((await seasonBadgeOf(opened))?.id ?? null) : null;
  return { site: access.site, role: access.role, config: opened.config, entry, document, preview, seasonNow };
}

export type EditorConfig = {
  entry: ContentEntry;
  media: SiteConfig["media"];
  locales: string[];
};
