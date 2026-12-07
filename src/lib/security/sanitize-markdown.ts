import { marked, type Token, type Tokens } from "marked";
import sanitizeHtml from "sanitize-html";
import { ALLOWED_TAGS } from "./sanitize-html";

/**
 * Nettoyage d'un texte Markdown avant écriture, par analyse (lexer `marked`, conforme CommonMark/GFM)
 * et non par expressions régulières : on voit le texte comme le moteur du site le verra.
 *
 * - HTML brut (bloc ou balise isolée) : liste blanche de balises et d'attributs, liens vérifiés ;
 * - liens, images, liens automatiques `<…>` et définitions `[1]: …` : seuls http(s), mailto, tel et les
 *   adresses relatives passent (entités HTML et caractères invisibles compris : `&#106;avascript:`) ;
 * - seules les parties dangereuses sont réécrites, le reste du texte est gardé à l'octet près ;
 * - on recommence jusqu'à ce que plus rien ne change (`<scr<script>ipt>`) ; ce qui ne peut pas être
 *   nettoyé est refusé (null) plutôt qu'enregistré.
 */

const MAX_PASSES = 5;

const TAGS = [...ALLOWED_TAGS, "img", "div", "span", "hr", "sup", "sub", "small", "code", "pre", "del", "mark", "h1", "h5", "h6", "figure", "figcaption", "table", "thead", "tbody", "tr", "th", "td"];
const ATTRIBUTES: Record<string, string[]> = {
  a: ["href", "title", "target", "rel"],
  img: ["src", "alt", "title", "width", "height", "loading"],
  "*": ["class"],
};
const URL_ATTRIBUTES = new Set(["href", "src"]);
const SCHEMES = new Set(["http", "https", "mailto", "tel"]);

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: TAGS,
  allowedAttributes: ATTRIBUTES,
  allowedSchemes: [...SCHEMES],
  allowedSchemesAppliedToAttributes: ["href", "src"],
  allowProtocolRelative: false,
  disallowedTagsMode: "discard",
};

const NAMED: Record<string, string> = { colon: ":", tab: "\t", newline: "\n", sol: "/", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", lpar: "(", rpar: ")" };

/** Adresse sans risque pour un lien ou une image : http(s), mailto, tel ou relative. */
export function isSafeUrl(href: string): boolean {
  const decoded = href
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)))
    .replace(/&#(\d+);?/g, (_, dec: string) => String.fromCodePoint(Math.min(parseInt(dec, 10), 0x10ffff)))
    .replace(/&([a-z]+);/gi, (match, name: string) => NAMED[name.toLowerCase()] ?? match);
  // Les navigateurs ignorent espaces, tabulations, retours à la ligne et caractères de contrôle dans le schéma.
  const compact = decoded.replace(/[\u0000-\u0020\u007f-\u009f\u00a0\u2028\u2029]/g, "");
  const head = compact.split(/[/?#]/, 1)[0] ?? "";
  if (/&[a-z0-9]+;?/i.test(head)) return false; // entité inconnue avant le chemin : on ne devine pas
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(compact);
  return !scheme || SCHEMES.has(scheme[1]!.toLowerCase());
}

const OPEN_TAG = /^<([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>$/;
const CLOSE_TAG = /^<\/([a-zA-Z][a-zA-Z0-9-]*)\s*>$/;
const ATTRIBUTE = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

const attributeAllowed = (tag: string, name: string) => (ATTRIBUTES[tag] ?? []).includes(name) || (ATTRIBUTES["*"] ?? []).includes(name);

/** Une balise isolée (`<span …>`, `</b>`) : gardée telle quelle si sûre, sinon réécrite ou retirée. */
function cleanSingleTag(tag: string): string | undefined {
  const close = CLOSE_TAG.exec(tag);
  if (close) return TAGS.includes(close[1]!.toLowerCase()) ? tag : "";
  const open = OPEN_TAG.exec(tag);
  if (!open) return undefined;
  const name = open[1]!.toLowerCase();
  if (!TAGS.includes(name)) return "";
  const kept: string[] = [];
  let changed = false;
  for (const match of open[2]!.matchAll(ATTRIBUTE)) {
    const attr = match[1]!.toLowerCase();
    const value = match[2] ?? match[3] ?? match[4];
    if (!attributeAllowed(name, attr) || (URL_ATTRIBUTES.has(attr) && (value === undefined || !isSafeUrl(value)))) {
      changed = true;
      continue;
    }
    kept.push(match[0]);
  }
  if (!changed) return tag;
  return `<${open[1]}${kept.map((a) => ` ${a}`).join("")}${open[3] ? " /" : ""}>`;
}

const ANY_TAG = /<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?>/g;

/**
 * HTML brut d'un jeton : identique s'il est sûr, sinon nettoyé balise par balise (le texte autour ne
 * bouge pas). Commentaires, déclarations ou balises incomplètes : analyse HTML complète (sanitize-html).
 */
function cleanHtml(raw: string): string {
  const body = raw.trimEnd();
  const trailing = raw.slice(body.length);
  if (/<[!?/a-zA-Z]/.test(body.replace(ANY_TAG, ""))) {
    const cleaned = sanitizeHtml(body, OPTIONS);
    return cleaned === body ? raw : cleaned + trailing;
  }
  const rebuilt = body.replace(ANY_TAG, (tag) => cleanSingleTag(tag) ?? "");
  return rebuilt === body ? raw : rebuilt + trailing;
}

type Fix = { from: string; to: string };

/** Corrections à appliquer au texte (vide : rien de dangereux). */
function findFixes(markdown: string): Fix[] {
  const fixes: Fix[] = [];
  const tokens = marked.lexer(markdown, { gfm: true });
  marked.walkTokens(tokens, (token: Token) => {
    if (token.type === "html") {
      const cleaned = cleanHtml(token.raw);
      if (cleaned !== token.raw) fixes.push({ from: token.raw, to: cleaned });
    } else if (token.type === "link" || token.type === "image") {
      const link = token as Tokens.Link | Tokens.Image;
      // Lien dangereux : on garde son texte, sans le lien.
      if (!isSafeUrl(link.href)) fixes.push({ from: link.raw, to: link.text.replace(/[<>]/g, "") });
    } else if (token.type === "def") {
      const def = token as Tokens.Def;
      if (!isSafeUrl(def.href)) fixes.push({ from: def.raw.trimEnd(), to: "" });
    }
  });
  return fixes;
}

/** Texte Markdown nettoyé, ou null s'il reste du contenu dangereux impossible à isoler. */
export function sanitizeMarkdown(markdown: string): string | null {
  let current = markdown;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const fixes = findFixes(current);
    if (fixes.length === 0) return current;
    let next = current;
    for (const fix of fixes) next = next.split(fix.from).join(fix.to);
    // Rien d'applicable (balise coupée par un préfixe de citation ou de liste…) : on refuse.
    if (next === current) return null;
    current = next;
  }
  return findFixes(current).length === 0 ? current : null;
}
