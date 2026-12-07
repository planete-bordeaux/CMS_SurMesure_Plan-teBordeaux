import type { Field, ObjectField, Promotion } from "@/lib/config/schema";
import { isPlainObject } from "./values";
import { stripTags } from "./text";

/**
 * « Mettre en avant » (clé `promote` d'un contenu) : un bouton de l'éditeur ajoute une carte qui résume le
 * document (titre, photo, extrait, lien) dans une liste d'un autre fichier (accueil, liste des actualités…),
 * ou l'en retire. Fonctions pures : le service (server/services/content.ts) lit, vérifie les droits et commite.
 *
 * Modèles de la carte (`item`) : texte avec des repères `{chemin|filtre…}` lus dans le document.
 * - chemin : `titre`, `seo.title`, `art.corps.*.image` (`*` = premier élément de la liste où la valeur est remplie),
 *   ou `$slug`, `$locale`, `$today` (date du jour, AAAA-MM-JJ) ;
 * - filtres : `texte` (HTML → texte brut), un nombre (coupe à n caractères, au mot, avec « … »), `html` (échappe < > & ").
 * Une liste de modèles = des solutions de repli : le premier dont tous les repères sont remplis l'emporte.
 */

export type PromoteContext = { data: unknown; slug?: string; locale?: string; today?: string };

const PLACEHOLDER = /\{([^{}]+)\}/g;

/** Valeur vide : rien d'autre que des balises et des espaces (une image compte comme remplie). */
function isEmpty(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === "number" || typeof value === "boolean") return false;
  if (typeof value !== "string") return true;
  return !/<img\b/i.test(value) && stripTags(value) === "";
}

function resolve(node: unknown, parts: string[]): unknown {
  if (parts.length === 0) return node;
  const [head, ...rest] = parts;
  if (head === "*") {
    if (!Array.isArray(node)) return undefined;
    for (const child of node) {
      const found = resolve(child, rest);
      if (!isEmpty(found)) return found;
    }
    return undefined;
  }
  if (Array.isArray(node) && /^\d+$/.test(head!)) return resolve(node[Number(head)], rest);
  return isPlainObject(node) ? resolve(node[head!], rest) : undefined;
}

function lookup(path: string, ctx: PromoteContext): unknown {
  if (path === "$slug") return ctx.slug;
  if (path === "$locale") return ctx.locale;
  if (path === "$today") return ctx.today ?? new Date().toISOString().slice(0, 10);
  return resolve(ctx.data, path.split("."));
}

function cut(text: string, max: number): string {
  const chars = [...text];
  if (chars.length <= max) return text;
  const head = chars.slice(0, max).join("");
  const space = head.lastIndexOf(" ");
  return `${(space > max * 0.6 ? head.slice(0, space) : head).replace(/[\s,;:.–-]+$/, "")}…`;
}

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function applyFilter(value: string, filter: string): string {
  if (filter === "texte") return stripTags(value);
  if (filter === "html") return escapeHtml(value);
  if (/^\d+$/.test(filter)) return cut(value, Number(filter));
  throw new Error(`Filtre inconnu « ${filter} » (texte, html ou un nombre).`);
}

/** Remplit un modèle ; null si l'un de ses repères est vide. */
export function fillPromoteTemplate(template: string, ctx: PromoteContext): string | null {
  let missing = false;
  const out = template.replace(PLACEHOLDER, (_all, inner: string) => {
    const [path, ...filters] = inner.split("|").map((part) => part.trim());
    const raw = lookup(path!, ctx);
    if (isEmpty(raw)) {
      missing = true;
      return "";
    }
    let value = String(raw);
    for (const filter of filters) value = applyFilter(value, filter);
    if (value.trim() === "") missing = true;
    return value;
  });
  return missing ? null : out;
}

/** Première solution de repli entièrement remplie (sinon chaîne vide). */
export function fillAlternatives(templates: string[], ctx: PromoteContext): string {
  for (const template of templates) {
    const filled = fillPromoteTemplate(template, ctx);
    if (filled !== null) return filled;
  }
  return "";
}

/** La liste ciblée et le schéma de ses éléments, d'après les champs du fichier cible. */
export function promoteListField(fields: Field[], dotted: string): Extract<Field, { type: "list" }> | undefined {
  let current: Field[] | undefined = fields;
  let found: Field | undefined;
  for (const part of dotted.split(".")) {
    found = current?.find((f) => f.name === part);
    current = found?.type === "object" ? found.fields : undefined;
  }
  return found?.type === "list" ? found : undefined;
}

/**
 * La carte, champs dans l'ordre du schéma de l'élément. Seuls les champs de `item` sont écrits (les champs masqués,
 * ex. `modele`, peuvent y être fixés) ; les autres restent absents, comme vides. `transform` nettoie les valeurs
 * écrites (HTML riche).
 */
export function buildPromotedItem(
  promotion: Promotion,
  ctx: PromoteContext,
  item: ObjectField,
  transform: (field: Field, value: unknown) => unknown = (_f, v) => v,
): Record<string, unknown> {
  for (const key of Object.keys(promotion.item)) {
    if (!item.fields.some((f) => f.name === key)) throw new Error(`« ${key} » n'est pas un champ des éléments de « ${promotion.list} ».`);
  }
  const out: Record<string, unknown> = {};
  for (const child of item.fields) {
    const templates = promotion.item[child.name];
    if (templates) out[child.name] = transform(child, fillAlternatives(templates, ctx));
  }
  return out;
}

/** Valeur qui identifie le document dans la liste (champ `match` de la carte). */
export function promoteKey(promotion: Promotion, ctx: PromoteContext): string {
  return fillAlternatives(promotion.item[promotion.match] ?? [], ctx);
}

export function isPromoted(list: unknown, promotion: Promotion, key: string): boolean {
  return Boolean(key) && Array.isArray(list) && list.some((entry) => isPlainObject(entry) && entry[promotion.match] === key);
}

/** Liste avec la carte (à sa place, une seule fois), raccourcie à `max` éléments. */
export function withPromoted(list: unknown, promotion: Promotion, card: Record<string, unknown>): unknown[] {
  const key = card[promotion.match];
  const rest = (Array.isArray(list) ? list : []).filter((entry) => !(isPlainObject(entry) && entry[promotion.match] === key));
  const next = promotion.position === "end" ? [...rest, card] : [card, ...rest];
  if (!promotion.max || next.length <= promotion.max) return next;
  return promotion.position === "end" ? next.slice(next.length - promotion.max) : next.slice(0, promotion.max);
}

export function withoutPromoted(list: unknown, promotion: Promotion, key: string): unknown[] {
  return (Array.isArray(list) ? list : []).filter((entry) => !(isPlainObject(entry) && entry[promotion.match] === key));
}

/** Chemin du fichier cible pour la langue du document. */
export function promoteTarget(promotion: Promotion, locale?: string): string {
  return promotion.file.replaceAll("{locale}", locale ?? "");
}

/** La mise en avant concerne-t-elle un document de cette langue ? */
export function promoteApplies(promotion: Promotion, locale?: string): boolean {
  if (promotion.file.includes("{locale}") && !locale) return false;
  return !promotion.locales || (locale !== undefined && promotion.locales.includes(locale));
}
