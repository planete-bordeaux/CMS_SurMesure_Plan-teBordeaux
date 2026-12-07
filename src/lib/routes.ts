import type { ContentEntry } from "@/lib/config/schema";

/** URL de l'interface pour un contenu. */
export function entryHref(siteSlug: string, entry: Pick<ContentEntry, "name" | "type" | "localized">, opts: { locale?: string; slug?: string } = {}) {
  const base = `/sites/${siteSlug}/contenu/${entry.name}`;
  if (entry.type === "file") return entry.localized && opts.locale ? `${base}/${opts.locale}` : base;
  if (!opts.slug) return base;
  return entry.localized && opts.locale ? `${base}/${opts.locale}/${opts.slug}` : `${base}/${opts.slug}`;
}

export const siteHref = (siteSlug: string, section?: "medias" | "historique" | "membres" | "reglages") =>
  section ? `/sites/${siteSlug}/${section}` : `/sites/${siteSlug}`;
