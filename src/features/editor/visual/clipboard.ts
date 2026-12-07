import type { Field } from "@/lib/config/schema";
import type { Path } from "@/lib/content/document";
import { stripInternal } from "@/lib/content/values";
import { getIn } from "../form-state";
import { describePath } from "./paths";

/**
 * Copier-coller de l'aperçu visuel : un bouton, un élément de liste, un bloc ou un simple texte se copie, puis se
 * colle ailleurs dans la page (ou sur une autre page du site) dès que la forme correspond.
 * - élément de liste copié + cible dans une liste de même forme → un nouvel élément, inséré après la cible ;
 * - bloc copié (objet) + cible dans un bloc de même forme → le bloc cible prend les valeurs copiées ;
 * - texte copié + cible de même type → la valeur est remplacée.
 * Le presse-papiers vit dans le navigateur, par site (copier sur une page, coller sur une autre).
 */

export type ClipKind = "item" | "object" | "value";
export type ClipEntry = {
  kind: ClipKind;
  signature: string;
  value: unknown;
  label: string;
  /** Élément de liste copié (chemin pointé) et page d'origine : l'aperçu peut cloner son rendu au collage. */
  item?: string;
  doc?: string;
};

/** Forme d'un champ (noms et types, récursivement) : deux blocs sont compatibles s'ils ont la même. */
export function shapeOf(field: Field): string {
  if (field.type === "object") return `{${field.fields.map((f) => `${f.name}:${shapeOf(f)}`).join(",")}}`;
  if (field.type === "list") return `[${shapeOf(field.item)}]`;
  return field.type;
}

type Block = { kind: ClipKind; path: Path; field: Field };

/** Le bloc qui contient un champ de la page : élément de liste, sinon objet parent, sinon le champ lui-même. */
export function blockOf(fields: Field[], path: Path): Block | null {
  const described = describePath(fields, path);
  if (!described) return null;
  if (described.group) return { kind: "item", path: described.group.path, field: described.group.list.item };
  if (path.length > 1) {
    const parent = describePath(fields, path.slice(0, -1));
    if (parent?.field.type === "object") return { kind: "object", path: path.slice(0, -1), field: parent.field };
  }
  return { kind: "value", path, field: described.field };
}

export function copyAt(fields: Field[], values: unknown, path: Path, label: string): ClipEntry | null {
  const block = blockOf(fields, path);
  if (!block) return null;
  const value = getIn(values, block.path);
  if (value === undefined) return null;
  // Sans les clés internes du formulaire (__key, __origin) : la copie est un nouvel élément, pas un alias.
  return {
    kind: block.kind,
    signature: shapeOf(block.field),
    value: stripInternal(structuredClone(value)),
    label,
    ...(block.kind === "item" ? { item: block.path.join(".") } : {}),
  };
}

export type PastePlan =
  /** Nouvel élément dans la liste `list`, à la position `index`. */
  | { action: "insert"; list: Path; index: number; value: unknown[]; select: Path }
  /** Remplacement de la valeur à `path`. */
  | { action: "replace"; path: Path; value: unknown; select: Path };

/** Identifiant caché d'un élément copié (repère de la page) : rendu unique pour ne pas doubler un repère existant. */
function freshIds(item: unknown, list: unknown[]): unknown {
  if (!item || typeof item !== "object" || Array.isArray(item)) return item;
  const copy = { ...(item as Record<string, unknown>) };
  if (typeof copy.id === "string" && copy.id) {
    const taken = new Set(list.map((entry) => (entry && typeof entry === "object" ? (entry as Record<string, unknown>).id : undefined)));
    let n = 2;
    let id = `${copy.id}-copie`;
    while (taken.has(id)) id = `${copy.id}-copie-${n++}`;
    copy.id = id;
  }
  return copy;
}

/** Où et comment coller `clip` quand la zone `path` est sélectionnée ; null si les formes ne correspondent pas. */
export function planPaste(fields: Field[], values: unknown, path: Path, clip: ClipEntry): PastePlan | null {
  const described = describePath(fields, path);
  if (!described) return null;

  if (clip.kind === "item") {
    // Remonte jusqu'à la liste dont les éléments ont la forme copiée (la cible peut être dans un sous-bloc).
    for (let k = path.length - 1; k >= 0; k--) {
      if (typeof path[k] !== "number") continue;
      const list = describePath(fields, path.slice(0, k))?.field;
      if (list?.type !== "list" || shapeOf(list.item) !== clip.signature) continue;
      const listPath = path.slice(0, k);
      const current = getIn(values, listPath);
      const items = Array.isArray(current) ? [...current] : [];
      const index = (path[k] as number) + 1;
      items.splice(index, 0, freshIds(structuredClone(clip.value), items));
      return { action: "insert", list: listPath, index, value: items, select: [...listPath, index] };
    }
    // Cible : une liste vide ou entière de même forme (ex. champ liste sélectionné).
    if (described.field.type === "list" && shapeOf(described.field.item) === clip.signature) {
      const current = getIn(values, path);
      const items = Array.isArray(current) ? [...current] : [];
      items.push(freshIds(structuredClone(clip.value), items));
      return { action: "insert", list: path, index: items.length - 1, value: items, select: [...path, items.length - 1] };
    }
    return null;
  }

  // Bloc ou valeur : la cible (ou l'un de ses parents) doit avoir la même forme.
  for (let k = path.length; k > 0; k--) {
    const target = path.slice(0, k);
    const field = describePath(fields, target)?.field;
    if (field && shapeOf(field) === clip.signature && (clip.kind === "value" ? k === path.length : field.type === "object")) {
      return { action: "replace", path: target, value: structuredClone(clip.value), select: path };
    }
  }
  return null;
}

const KEY = (site: string) => `triaina-clipboard:${site}`;

export function readClip(site: string): ClipEntry | null {
  try {
    const raw = localStorage.getItem(KEY(site));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ClipEntry;
    return parsed && typeof parsed.signature === "string" && ["item", "object", "value"].includes(parsed.kind) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeClip(site: string, clip: ClipEntry) {
  try {
    localStorage.setItem(KEY(site), JSON.stringify(clip));
  } catch {
    // Stockage indisponible : le presse-papiers vaut pour cet écran seulement (gardé en mémoire par l'éditeur).
  }
}
