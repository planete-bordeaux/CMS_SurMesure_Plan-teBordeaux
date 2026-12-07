/**
 * Utilitaires texte sans dépendance (utilisables côté client et serveur).
 * Pas de sécurité ici : le nettoyage du HTML se fait dans lib/security.
 */

const ENTITIES: Record<string, string> = { "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };

/** Texte lisible d'un fragment HTML (« Bonjour<br><em>à tous</em> » → « Bonjour à tous »). */
export function stripTags(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/(p|li|h\d|blockquote|div)>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (e) => ENTITIES[e] ?? e)
    .replace(/\s+/g, " ")
    .trim();
}

/** Longueur visible d'une valeur (texte brut pour le HTML). */
export function visibleLength(value: string, html = false): number {
  return [...(html ? stripTags(value) : value)].length;
}

/** Remplace « {zone} · {type} » par les valeurs d'un élément. */
export function fillTemplate(template: string, values: Record<string, unknown>): string {
  return template
    .replace(/\{(?:fields\.)?([\w.-]+)\}/g, (_, key: string) => {
      const value = key.split(".").reduce<unknown>((acc, part) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[part] : undefined), values);
      return value === undefined || value === null ? "" : stripTags(String(value));
    })
    .replace(/\s*·\s*$/, "")
    .trim();
}

/** Identifiant d'URL : « Suite Panoramique ! » → « suite-panoramique ». */
export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/** Langues écrites de droite à gauche. */
const RTL = new Set(["ar", "he", "fa", "ur", "ps", "yi"]);
export function directionFor(locale?: string): "ltr" | "rtl" {
  return locale && RTL.has(locale.split("-")[0]!) ? "rtl" : "ltr";
}

/** Libellé de champ avec valeurs vivantes (« Titre · {titre} ») : chaque valeur est raccourcie pour rester lisible. */
export function fillLabel(label: string, values: Record<string, unknown>, maxPerValue = 48): string {
  if (!label.includes("{")) return label;
  const short = (text: string) => {
    const clean = text.replace(/\s+/g, " ").trim();
    return clean.length > maxPerValue ? `${clean.slice(0, maxPerValue - 1).trim()}…` : clean;
  };
  const filled = label
    .replace(/\{(?:fields\.)?([\w.-]+)\}/g, (_, key: string) => {
      const value = key.split(".").reduce<unknown>((acc, part) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[part] : undefined), values);
      return value === undefined || value === null ? "" : short(stripTags(String(value)));
    })
    .replace(/\s*·\s*$/, "")
    .trim();
  return filled || label.replace(/\s*·?\s*\{[^}]*\}/g, "").trim() || label;
}
