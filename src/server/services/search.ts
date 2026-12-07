import "server-only";
import { collectionDir, basename, stripExtension } from "@/lib/config/paths";
import type { Field } from "@/lib/config/schema";
import { decodeText, parseContent } from "@/lib/content/document";
import { isPlainObject } from "@/lib/content/values";
import { stripTags } from "@/lib/content/text";
import { entryHref } from "@/lib/routes";
import { can } from "@/lib/security/permissions";
import { requireSiteAccess, type Actor } from "../access";
import { openSite } from "../site-store";
import { documentLabel } from "./content";

/**
 * Index de recherche d'un site pour la palette ⌘K : titres, textes, médias.
 * Construit à la demande et mis en cache par commit (le contenu ne change qu'au commit).
 */

export type SearchItem = {
  kind: "document" | "media";
  title: string;
  subtitle: string;
  href: string;
  locale?: string;
  /** Texte brut indexé (tronqué). */
  text: string;
};

const cache = new Map<string, { sha: string; items: SearchItem[] }>();

/** Clés techniques d'un contenu saisonnier : jamais indexées (les valeurs des saisons, elles, le sont). */
const SEASON_KEYS = new Set(["seasons", "hiddenFields", "independent", "hidden"]);

function collectText(value: unknown, fields: Field[] | undefined, out: string[], skip?: Set<string>) {
  if (typeof value === "string") out.push(stripTags(value));
  else if (Array.isArray(value)) value.forEach((v) => collectText(v, undefined, out, skip));
  else if (isPlainObject(value)) {
    for (const [key, v] of Object.entries(value)) {
      if (skip?.has(key)) continue;
      const field = fields?.find((f) => f.name === key);
      if (field?.type === "image" || field?.type === "file" || field?.type === "url" || field?.hidden) continue;
      collectText(v, field?.type === "object" ? field.fields : undefined, out, skip);
    }
  }
}

export type SearchPayload = {
  site: { slug: string; name: string; url: string | null };
  entries: Array<{ name: string; label: string; type: "collection" | "file"; href: string }>;
  canManage: boolean;
  items: SearchItem[];
};

export async function searchIndex(actor: Actor, siteSlug: string): Promise<SearchPayload> {
  const access = await requireSiteAccess(actor, siteSlug);
  const opened = await openSite(access);
  const payload = (items: SearchItem[]): SearchPayload => ({
    site: { slug: access.site.slug, name: access.site.name, url: access.site.url },
    entries: opened.config.content.map((e) => ({
      name: e.name,
      label: e.label,
      type: e.type,
      href: entryHref(access.site.slug, e, { locale: e.type === "file" && e.localized ? opened.config.site.default_locale : undefined }),
    })),
    canManage: can(access.role, "members:manage"),
    items,
  });
  const head = await opened.store.head();
  const cached = cache.get(access.site.id);
  if (cached?.sha === head.sha) return payload(cached.items);

  const items: SearchItem[] = [];
  for (const entry of opened.config.content) {
    const locales = entry.localized ? opened.config.site.locales : [undefined];
    for (const locale of locales) {
      const paths =
        entry.type === "collection"
          ? (await opened.store.list(collectionDir(entry, locale))).map((f) => f.path)
          : [entry.localized ? entry.path.replaceAll("{locale}", locale!) : entry.path];
      const files = await opened.store.readMany(paths);
      files.forEach((file, i) => {
        if (!file) return;
        try {
          const data = parseContent(decodeText(file.bytes), entry.format).data;
          const slug = entry.type === "collection" ? stripExtension(basename(paths[i]!)) : undefined;
          const parts: string[] = [];
          collectText(data, entry.fields, parts, entry.seasonal ? SEASON_KEYS : undefined);
          items.push({
            kind: "document",
            title: documentLabel(entry, data, slug),
            subtitle: entry.label,
            href: entryHref(access.site.slug, entry, { locale, slug }),
            locale,
            text: parts.join(" ").replace(/\s+/g, " ").slice(0, 4000),
          });
        } catch {}
      });
    }
  }

  if (opened.config.media) {
    for (const file of await opened.store.list(opened.config.media.dir)) {
      const name = basename(file.path);
      items.push({
        kind: "media",
        title: name,
        subtitle: "Média",
        href: `/sites/${access.site.slug}/medias?fichier=${encodeURIComponent(file.path)}`,
        text: name.replace(/[-_.]/g, " "),
      });
    }
  }

  cache.set(access.site.id, { sha: head.sha, items });
  return payload(items);
}
