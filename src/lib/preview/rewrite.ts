/**
 * Réécriture des adresses d'une page du site pour l'aperçu.
 *
 * La page est servie par le CMS sous un préfixe (/apercu/<jeton>/…). Les adresses
 * absolues du site (« /assets/x.jpg », ou « https://www.site.fr/assets/x.jpg ») doivent
 * donc passer par ce préfixe ; les adresses relatives fonctionnent telles quelles.
 * Seuls les attributs HTML et les url() CSS sont réécrits : c'est suffisant pour un site statique.
 */

export type RewriteContext = {
  /** Préfixe d'aperçu, sans « / » final : « /apercu/abc ». */
  prefix: string;
  /** Origines considérées comme le site lui-même (https://www.site.fr). */
  origins: string[];
};

const URL_ATTRIBUTES = new Set(["src", "href", "poster", "action", "data-src", "data-bg", "data-background", "data-background-image", "data-poster"]);
const SRCSET_ATTRIBUTES = new Set(["srcset", "data-srcset", "imagesrcset"]);
/**
 * Variantes des scripts de chargement différé (EWWW, WP Rocket…) : data-srcset-webp, data-lazy-srcset,
 * data-src-webp, data-back, data-back-webp, data-lazy-src… Sans elles, la photo est demandée hors de l'aperçu.
 */
const DATA_SRCSET = /^data-[\w-]*srcset[\w-]*$/;
const DATA_URL = /^data-[\w-]*(?:src|bg|back|background|poster|image|url|href)[\w-]*$/;

export function rewriteUrl(url: string, ctx: RewriteContext): string {
  const trimmed = url.trim();
  if (trimmed.startsWith("//")) return url;
  if (trimmed.startsWith("/")) return trimmed.startsWith(`${ctx.prefix}/`) ? trimmed : `${ctx.prefix}${trimmed}`;
  for (const origin of ctx.origins) {
    if (trimmed === origin || trimmed.startsWith(`${origin}/`) || trimmed.startsWith(`${origin}?`) || trimmed.startsWith(`${origin}#`)) {
      const rest = trimmed.slice(origin.length);
      return `${ctx.prefix}${rest.startsWith("/") ? rest : `/${rest}`}`;
    }
  }
  return url;
}

export function rewriteSrcset(value: string, ctx: RewriteContext): string {
  return value
    .split(",")
    .map((candidate) => {
      const match = /^(\s*)(\S+)(.*)$/s.exec(candidate);
      return match ? `${match[1]}${rewriteUrl(match[2]!, ctx)}${match[3]}` : candidate;
    })
    .join(",");
}

export function rewriteCss(css: string, ctx: RewriteContext): string {
  return css
    .replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (whole, quote: string, url: string) => (url.startsWith("data:") ? whole : `url(${quote}${rewriteUrl(url, ctx)}${quote})`))
    .replace(/@import\s+(["'])([^"']+)\1/gi, (_, quote: string, url: string) => `@import ${quote}${rewriteUrl(url, ctx)}${quote}`);
}

/** Réécrit les attributs d'une balise ouvrante (« <img src=… srcset=…> »). */
function rewriteTag(tag: string, ctx: RewriteContext): string {
  const name = /^<([a-z][\w-]*)/i.exec(tag)?.[1]?.toLowerCase() ?? "";
  let out = tag.replace(/(\s)([\w:-]+)(\s*=\s*)("([^"]*)"|'([^']*)'|([^\s"'>]+))/g, (whole, space: string, attr: string, eq: string, _v, dq?: string, sq?: string, bare?: string) => {
    const key = attr.toLowerCase();
    const value = dq ?? sq ?? bare ?? "";
    const quote = dq !== undefined ? '"' : sq !== undefined ? "'" : '"';
    let next: string | null = null;
    if (URL_ATTRIBUTES.has(key)) next = rewriteUrl(value, ctx);
    else if (SRCSET_ATTRIBUTES.has(key) || DATA_SRCSET.test(key)) next = rewriteSrcset(value, ctx);
    else if (DATA_URL.test(key)) next = rewriteUrl(value, ctx);
    else if (key === "style") next = rewriteCss(value, ctx);
    return next === null ? whole : `${space}${attr}${eq}${quote}${next}${quote}`;
  });
  // Vidéos : l'affiche suffit dans l'aperçu (pas de lecture automatique de gros fichiers).
  if (name === "video") {
    out = out.replace(/\s(autoplay|preload)(\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?/gi, "").replace(/^<video/i, '<video preload="none"');
  }
  return out;
}

/**
 * Réécrit une page HTML complète et y injecte `headHtml` (début de <head>) et
 * `bodyHtml` (fin de <body>). Les balises <base> et CSP <meta> du site sont retirées.
 */
export function rewriteHtml(html: string, ctx: RewriteContext & { headHtml: string; bodyHtml: string }): string {
  let headInjected = false;
  let out = html.replace(
    /<!--[\s\S]*?-->|<(script|style)\b[^>]*>([\s\S]*?)<\/\1\s*>|<[a-z][^>]*>/gi,
    (chunk, element?: string, inner?: string) => {
      if (chunk.startsWith("<!--")) return chunk;
      if (element) {
        const open = chunk.slice(0, chunk.indexOf(">") + 1);
        const close = chunk.slice(chunk.lastIndexOf("<"));
        const body = element.toLowerCase() === "style" ? rewriteCss(inner ?? "", ctx) : (inner ?? "");
        return `${rewriteTag(open, ctx)}${body}${close}`;
      }
      if (/^<base\b/i.test(chunk)) return "";
      if (/^<meta\b/i.test(chunk) && /http-equiv\s*=\s*["']?content-security-policy/i.test(chunk)) return "";
      if (!headInjected && /^<head\b/i.test(chunk)) {
        headInjected = true;
        return `${chunk}${ctx.headHtml}`;
      }
      return rewriteTag(chunk, ctx);
    },
  );
  if (!headInjected) out = `${ctx.headHtml}${out}`;
  const bodyEnd = out.search(/<\/body\s*>(?![\s\S]*<\/body\s*>)/i);
  return bodyEnd === -1 ? `${out}${ctx.bodyHtml}` : `${out.slice(0, bodyEnd)}${ctx.bodyHtml}${out.slice(bodyEnd)}`;
}
