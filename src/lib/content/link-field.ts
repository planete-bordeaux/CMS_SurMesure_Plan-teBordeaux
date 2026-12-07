import type { Field } from "@/lib/config/schema";

/** Mots qui désignent l'adresse d'un lien (champ qui peut recevoir un fichier). */
const LINK_WORDS = new Set(["lien", "link", "href", "url"]);
/** Mots qui désignent le texte affiché ou le libellé d'un lien : « lien_texte », « link_label »… ne sont pas des adresses. */
const TEXT_WORDS = new Set(["texte", "text", "label", "libelle", "titre", "title"]);

/** Mots d'un nom de champ : séparés par tout ce qui n'est pas une lettre ou par une majuscule (camelCase), sans accents. */
function words(name: string): string[] {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
}

/**
 * Champ lien qui peut recevoir un fichier (menu PDF…) : explicite (`upload`), sinon type url, sinon champ texte
 * dont le nom contient lien / link / href / url, sauf s'il désigne le texte ou le libellé du lien.
 */
export function acceptsUpload(field: Field): boolean {
  if (field.type !== "string" && field.type !== "url") return false;
  if (field.upload !== undefined) return field.upload;
  if (field.type === "url") return true;
  const parts = words(field.name);
  return parts.some((w) => LINK_WORDS.has(w)) && !parts.some((w) => TEXT_WORDS.has(w));
}
