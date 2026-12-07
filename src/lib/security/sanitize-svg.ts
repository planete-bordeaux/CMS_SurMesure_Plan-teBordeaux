import sanitizeHtml from "sanitize-html";

/**
 * Nettoyage des SVG envoyés : un SVG peut contenir du JavaScript.
 * Liste blanche de balises et d'attributs de dessin ; scripts, gestionnaires
 * d'événements, foreignObject, liens externes et styles sont retirés.
 */

const TAGS = [
  "svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "tspan", "textPath",
  "defs", "linearGradient", "radialGradient", "stop", "clipPath", "mask", "pattern", "use", "symbol", "title", "desc",
  "filter", "feGaussianBlur", "feOffset", "feBlend", "feColorMatrix", "feMerge", "feMergeNode", "feFlood", "feComposite",
];

const ATTRIBUTES = [
  "id", "class", "viewBox", "xmlns", "xmlns:xlink", "version", "width", "height", "x", "y", "x1", "y1", "x2", "y2", "dx", "dy",
  "cx", "cy", "r", "rx", "ry", "fx", "fy", "d", "points", "pathLength", "transform", "opacity", "fill", "fill-opacity", "fill-rule",
  "stroke", "stroke-width", "stroke-opacity", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "stroke-dashoffset",
  "stroke-miterlimit", "clip-rule", "clip-path", "mask", "filter", "offset", "stop-color", "stop-opacity", "gradientUnits",
  "gradientTransform", "spreadMethod", "patternUnits", "patternTransform", "preserveAspectRatio", "font-family", "font-size",
  "font-weight", "font-style", "text-anchor", "dominant-baseline", "letter-spacing", "word-spacing", "visibility", "display",
  "href", "xlink:href", "in", "in2", "result", "stdDeviation", "mode", "values", "type", "flood-color", "flood-opacity",
  "operator", "k1", "k2", "k3", "k4", "color", "role", "aria-label", "aria-hidden", "focusable",
];

export function sanitizeSvg(svg: string): string {
  const clean = sanitizeHtml(svg, {
    allowedTags: TAGS,
    allowedAttributes: { "*": ATTRIBUTES },
    parser: { xmlMode: true, lowerCaseTags: false, lowerCaseAttributeNames: false },
    allowedSchemes: [],
    allowedSchemesAppliedToAttributes: [],
    disallowedTagsMode: "discard",
    exclusiveFilter: (frame) => {
      // <use> ne peut pointer que vers un élément du même fichier (#id).
      const href = frame.attribs.href ?? frame.attribs["xlink:href"];
      return Boolean(href && !href.startsWith("#"));
    },
    transformTags: {
      "*": (tagName, attribs) => {
        const out: Record<string, string> = {};
        for (const [key, value] of Object.entries(attribs)) {
          if (/^on/i.test(key)) continue;
          if (/(javascript|data|vbscript):/i.test(value) || /url\(\s*['"]?\s*(?!#)/i.test(value)) continue;
          out[key] = value;
        }
        return { tagName, attribs: out };
      },
    },
  });
  if (!/^\s*<svg[\s>]/i.test(clean)) throw new Error("Fichier SVG invalide.");
  return clean;
}
