import sanitizeHtml from "sanitize-html";

/**
 * Nettoyage du HTML riche côté serveur (liste blanche).
 * Seules les balises produites par l'éditeur sont conservées ; tout le reste
 * (scripts, styles, attributs on*, iframes…) est retiré.
 */

export const ALLOWED_TAGS = ["p", "br", "strong", "b", "em", "i", "u", "s", "a", "ul", "ol", "li", "h2", "h3", "h4", "blockquote", "span", "small"];

/** Classes d'un <span> : mots simples seulement (mise en forme du site, ex. « signature »). */
const SAFE_CLASS = /^[A-Za-z_][A-Za-z0-9_-]*$/;

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ALLOWED_TAGS,
  // <span class="…"> : styles propres au site (police d'accent, couleur de la charte…) gardés tels quels ;
  // data-* : réglages lus par le site (effets de défilement…), sans effet hors de son code.
  allowedAttributes: { a: ["href", "target", "rel", "title", "class", "data-*"], span: ["class", "data-*"] },
  allowedSchemes: ["http", "https", "mailto", "tel"],
  allowedSchemesAppliedToAttributes: ["href"],
  allowProtocolRelative: false,
  disallowedTagsMode: "discard",
  transformTags: {
    span: (tagName, attribs) => {
      const out: Record<string, string> = {};
      const classes = (attribs.class ?? "").split(/\s+/).filter((c) => SAFE_CLASS.test(c));
      if (classes.length) out.class = classes.join(" ");
      for (const [name, value] of Object.entries(attribs)) if (/^data-[a-z0-9-]+$/.test(name)) out[name] = value;
      return { tagName, attribs: out };
    },
    // Liens externes ouverts dans un nouvel onglet : on force rel="noopener noreferrer".
    // class et data-* gardés comme pour <span> : ex. lien document du site (class="doc-a" data-ext="pdf" = badge « PDF »).
    a: (tagName, attribs) => {
      const out: Record<string, string> = {};
      const classes = (attribs.class ?? "").split(/\s+/).filter((c) => SAFE_CLASS.test(c));
      if (classes.length) out.class = classes.join(" ");
      for (const [name, value] of Object.entries(attribs)) if (/^data-[a-z0-9-]+$/.test(name)) out[name] = value;
      if (attribs.href) out.href = attribs.href;
      if (attribs.title) out.title = attribs.title;
      if (attribs.target === "_blank") {
        out.target = "_blank";
        out.rel = "noopener noreferrer";
      }
      return { tagName, attribs: out };
    },
  },
};

export function sanitizeRichText(html: string): string {
  // Même écriture que Tiptap et que les fichiers existants : <br> et non <br />.
  // Un <span> sans classe ni réglage ne sert à rien : on garde seulement son texte.
  return sanitizeHtml(html, OPTIONS)
    .replace(/<br\s*\/>/g, "<br>")
    .replace(/<span>([^<]*)<\/span>/g, "$1");
}

/** Texte brut d'un contenu HTML (recherche, diff lisible, compteurs). */
export function htmlToText(html: string): string {
  return sanitizeHtml(html.replace(/<br\s*\/?>/gi, " ").replace(/<\/(p|li|h\d|blockquote)>/gi, " "), {
    allowedTags: [],
    allowedAttributes: {},
  })
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}
