import type { Field } from "@/lib/config/schema";
import type { Path } from "@/lib/content/document";
import { KEY } from "@/lib/content/values";
import type { ListInfo, StructureOp } from "@/lib/preview/protocol";
import { getIn } from "../form-state";
import { shapeOf } from "./clipboard";
import { describePath } from "./paths";

/**
 * Éléments de liste modifiables depuis l'aperçu (repères data-triaina-item du site) : dupliquer, supprimer,
 * déplacer — dans la même liste, ou vers une autre liste dont les éléments ont la même forme (un bouton d'une
 * section vers une autre section). Chaque opération est décrite par les changements de contenu à faire, par
 * l'opération à rejouer sur la page, et par son inverse (bouton « Annuler »).
 */

export const toDotted = (path: Path) => path.join(".");

/** « grill.boutons.1 » → ["grill", "boutons", 1]. */
export function parseItemPath(dotted: string): Path {
  return dotted.split(".").map((part) => (/^\d+$/.test(part) ? Number(part) : part));
}

/** Toutes les listes présentes dans le contenu affiché, avec la forme de leurs éléments. */
export function editableLists(fields: Field[], values: unknown): Record<string, ListInfo> {
  const out: Record<string, ListInfo> = {};
  const visit = (field: Field, value: unknown, path: Path) => {
    if (field.readonly || field.hidden) return;
    if (field.type === "list") {
      const objects = field.item.type === "object";
      out[toDotted(path)] = { shape: shapeOf(field.item), dup: objects, remove: true };
      if (Array.isArray(value)) value.forEach((item, index) => visit(field.item, item, [...path, index]));
    } else if (field.type === "object") {
      const data = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
      for (const child of field.fields) visit(child, data[child.name], [...path, child.name]);
    }
  };
  const data = values && typeof values === "object" ? (values as Record<string, unknown>) : {};
  for (const field of fields) visit(field, data[field.name], [field.name]);
  return out;
}

export type ItemRequest = { action: "duplicate" | "remove" | "move"; item: string; list?: string; index?: number };
export type Change = { path: Path; value: unknown[] };
export type ItemPlan = { changes: Change[]; op: StructureOp; undo: { changes: Change[]; op: StructureOp }; label: string };

/** Copie d'un élément : sans clés internes, repère `id` rendu unique dans la liste d'arrivée. */
/** Retire les clés React (__key) à toute profondeur ; withKeys en redonne de nouvelles. */
function dropKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(dropKeys);
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) if (k !== KEY) out[k] = dropKeys(v);
  return out;
}

/**
 * Copie d'un élément. Elle garde l'index d'origine (__origin) de l'élément copié : à l'enregistrement,
 * computeOperations la fusionne avec l'élément du fichier, comme l'original, donc les champs cachés ou en
 * lecture seule et les clés inconnues sont recopiés au lieu d'être remis à vide.
 */
function copyOf(item: unknown, into: unknown[]): unknown {
  const copy = dropKeys(structuredClone(item));
  if (copy && typeof copy === "object" && !Array.isArray(copy) && typeof (copy as Record<string, unknown>).id === "string") {
    const record = copy as Record<string, unknown>;
    const taken = new Set(into.map((entry) => (entry && typeof entry === "object" ? (entry as Record<string, unknown>).id : undefined)));
    let id = `${record.id}-copie`;
    for (let n = 2; taken.has(id); n++) id = `${record.id}-copie-${n}`;
    record.id = id;
  }
  return copy;
}

const listAt = (values: unknown, path: Path) => {
  const current = getIn(values, path);
  return Array.isArray(current) ? current : null;
};

export function planItem(fields: Field[], values: unknown, request: ItemRequest, labelOf: (path: Path) => string): ItemPlan | null {
  const lists = editableLists(fields, values);
  const itemPath = parseItemPath(request.item);
  const index = itemPath[itemPath.length - 1];
  if (typeof index !== "number") return null;
  const listPath = itemPath.slice(0, -1);
  const listKey = toDotted(listPath);
  const info = lists[listKey];
  const items = listAt(values, listPath);
  if (!info || !items || index >= items.length || !describePath(fields, itemPath)) return null;
  const label = labelOf(itemPath);

  if (request.action === "duplicate") {
    if (!info.dup) return null;
    const next = [...items];
    next.splice(index + 1, 0, copyOf(items[index], items));
    return {
      label,
      changes: [{ path: listPath, value: next }],
      op: { op: "duplicate", source: request.item, list: listKey, index: index + 1 },
      undo: { changes: [{ path: listPath, value: items }], op: { op: "remove", item: `${listKey}.${index + 1}` } },
    };
  }

  if (request.action === "remove") {
    if (!info.remove) return null;
    return {
      label,
      changes: [{ path: listPath, value: items.filter((_, k) => k !== index) }],
      op: { op: "remove", item: request.item },
      undo: { changes: [{ path: listPath, value: items }], op: { op: "restore", item: request.item } },
    };
  }

  // Déplacement : vers `list` (même forme), à la position `index` comptée dans la liste d'arrivée AVANT le retrait.
  const targetKey = request.list ?? listKey;
  const target = lists[targetKey];
  if (!target || target.shape !== info.shape || request.index === undefined) return null;
  const targetPath = parseItemPath(targetKey);
  if (targetKey === listKey) {
    const final = request.index > index ? request.index - 1 : request.index;
    if (final === index || final > items.length - 1) return null;
    const next = items.filter((_, k) => k !== index);
    next.splice(final, 0, items[index]);
    return {
      label,
      changes: [{ path: listPath, value: next }],
      op: { op: "move", item: request.item, list: listKey, index: final },
      undo: { changes: [{ path: listPath, value: items }], op: { op: "move", item: `${listKey}.${final}`, list: listKey, index } },
    };
  }
  // Pas de dépôt dans une liste contenue dans la liste de départ (ses chemins bougeraient avec le retrait).
  if (targetKey.startsWith(`${listKey}.`) || listKey.startsWith(`${targetKey}.`)) return null;
  const into = listAt(values, targetPath) ?? [];
  const final = Math.min(request.index, into.length);
  const nextTarget = [...into];
  nextTarget.splice(final, 0, items[index]);
  return {
    label,
    changes: [
      { path: listPath, value: items.filter((_, k) => k !== index) },
      { path: targetPath, value: nextTarget },
    ],
    op: { op: "move", item: request.item, list: targetKey, index: final },
    undo: {
      changes: [
        { path: listPath, value: items },
        { path: targetPath, value: into },
      ],
      op: { op: "move", item: `${targetKey}.${final}`, list: listKey, index },
    },
  };
}
