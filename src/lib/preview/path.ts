/**
 * Adresse de la page d'un document sur le site, à partir du gabarit « preview »
 * de la config : « {url} », « /{locale}/{slug} », « /chambres/{fields.slug} »…
 */

export function previewPagePath(
  template: string | undefined,
  values: Record<string, unknown>,
  context: { locale?: string; slug?: string; siteUrls?: Array<string | null | undefined> },
): string | null {
  if (!template) return null;
  let missing = false;
  let path = template.replace(/\{(?:fields\.)?([^}]+)\}/g, (_, key: string) => {
    const value =
      key === "locale"
        ? context.locale
        : key === "slug"
          ? context.slug
          : key.split(".").reduce<unknown>((acc, part) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[part] : undefined), values);
    if (value === undefined || value === null || value === "") missing = true;
    return value === undefined || value === null ? "" : String(value).trim();
  });
  if (missing) return null;

  // Adresse complète du site lui-même : on ne garde que le chemin.
  if (/^https?:\/\//i.test(path)) {
    let url: URL;
    try {
      url = new URL(path);
    } catch {
      return null;
    }
    const own = (context.siteUrls ?? []).some((site) => {
      try {
        return site ? new URL(site).origin === url.origin : false;
      } catch {
        return false;
      }
    });
    if (!own) return null;
    path = `${url.pathname}${url.search}`;
  }

  path = path.split("#")[0]!.replace(/\/{2,}/g, "/");
  if (!path.startsWith("/")) path = `/${path}`;
  if (path.includes("\0") || path.includes("\\") || path.split("/").some((s) => s === ".." || s === ".")) return null;
  return path;
}

/** Chemin de page comparable : sans requête, ancre, « .html », « /index » ni « / » final. */
export function normalizePagePath(path: string): string {
  let clean = path.split(/[?#]/)[0] || "/";
  try {
    clean = decodeURI(clean);
  } catch {
    // Encodage invalide : on compare tel quel.
  }
  clean = clean
    .replace(/\/{2,}/g, "/")
    .replace(/\/index\.html?$/i, "/")
    .replace(/\.html?$/i, "");
  if (clean.length > 1) clean = clean.replace(/\/+$/, "");
  return clean.startsWith("/") ? clean : `/${clean}`;
}

/** Traductions déclarées par une page (<link rel="alternate" hreflang="…" href="…">), en chemins. */
export function alternateLinks(html: string): Array<{ hreflang: string; path: string }> {
  const links: Array<{ hreflang: string; path: string }> = [];
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const attr = (name: string) => new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
    const rel = attr("rel");
    const hreflang = attr("hreflang");
    const href = attr("href");
    if (!rel || !hreflang || !href || !/\balternate\b/i.test(rel[2] ?? rel[3] ?? rel[4] ?? "")) continue;
    const value = (href[2] ?? href[3] ?? href[4] ?? "").trim();
    let path: string;
    try {
      path = new URL(value, "http://site.invalid").pathname;
    } catch {
      continue;
    }
    links.push({ hreflang: (hreflang[2] ?? hreflang[3] ?? hreflang[4] ?? "").toLowerCase(), path });
  }
  return links;
}
