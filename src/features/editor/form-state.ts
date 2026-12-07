import type { Field } from "@/lib/config/schema";
import { isPlainObject, KEY, ORIGIN, type Values } from "@/lib/content/values";
import type { Path } from "@/lib/content/document";

/** Outils d'état du formulaire d'édition (immuables, partage structurel). */

export function getIn(source: unknown, path: Path): unknown {
  let node = source;
  for (const key of path) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Record<string | number, unknown>)[key];
  }
  return node;
}

export function setIn<T>(source: T, path: Path, value: unknown): T {
  if (path.length === 0) return value as T;
  const [head, ...rest] = path;
  // Un index sur une valeur absente crée une liste (jamais un objet `{ 0: … }`, refusé à l'enregistrement).
  if (Array.isArray(source) || (typeof head === "number" && !isPlainObject(source))) {
    const copy = Array.isArray(source) ? [...source] : [];
    copy[head as number] = setIn(copy[head as number], rest, value);
    return copy as T;
  }
  const base: Record<string, unknown> = isPlainObject(source) ? source : {};
  return { ...base, [head as string]: setIn(base[head as string], rest, value) } as T;
}

/** Supprime la clé à `path` (immuable) ; avec `prune`, les objets parents devenus vides sont retirés aussi. */
export function deleteIn<T>(source: T, path: Path, prune = false): T {
  if (path.length === 0 || (!isPlainObject(source) && !Array.isArray(source))) return source;
  const [head, ...rest] = path;
  if (Array.isArray(source)) {
    if (rest.length === 0) return source;
    const copy = [...source];
    copy[head as number] = deleteIn(copy[head as number], rest, prune);
    return copy as T;
  }
  const copy: Record<string, unknown> = { ...source };
  if (rest.length === 0) {
    delete copy[head as string];
    return copy as T;
  }
  const child = deleteIn(copy[head as string], rest, prune);
  if (prune && isPlainObject(child) && Object.keys(child).length === 0 && typeof rest[0] !== "number") delete copy[head as string];
  else copy[head as string] = child;
  return copy as T;
}

let counter = 0;
export const newKey = () => `k${Date.now().toString(36)}${(counter++).toString(36)}`;

/** Ajoute une clé stable (__key) à chaque élément de liste (clé React, réordonnancement). */
export function withKeys(values: Values, fields: Field[]): Values {
  const walk = (value: unknown, field: Field): unknown => {
    if (field.type === "object" && isPlainObject(value)) {
      const out: Values = { ...value };
      for (const child of field.fields) {
        const next = walk(value[child.name], child);
        if (next !== undefined || child.name in value) out[child.name] = next;
      }
      return out;
    }
    if (field.type === "list" && Array.isArray(value)) {
      return value.map((item) => {
        if (field.item.type === "object" && isPlainObject(item)) {
          return { ...(walk(item, field.item) as Values), [KEY]: (item[KEY] as string | undefined) ?? newKey() };
        }
        return item;
      });
    }
    return value;
  };
  const out: Values = { ...values };
  for (const field of fields) {
    const next = walk(values[field.name], field);
    if (next !== undefined || field.name in values) out[field.name] = next;
  }
  return out;
}

/** Après un enregistrement, l'ordre du fichier est celui du formulaire : on réindexe __origin. */
export function reindexOrigins(values: Values, fields: Field[]): Values {
  const walk = (value: unknown, field: Field): unknown => {
    if (field.type === "object" && isPlainObject(value)) {
      const out: Values = { ...value };
      for (const child of field.fields) out[child.name] = walk(value[child.name], child);
      return out;
    }
    if (field.type === "list" && Array.isArray(value)) {
      return value.map((item, index) =>
        field.item.type === "object" && isPlainObject(item) ? { ...(walk(item, field.item) as Values), [ORIGIN]: index } : item,
      );
    }
    return value;
  };
  const out: Values = { ...values };
  for (const field of fields) out[field.name] = walk(values[field.name], field);
  return out;
}

export const pathKey = (path: Path) => path.join(".");

/** Premier champ d'un type donné (pour les aperçus SEO). */
export function findField(fields: Field[], predicate: (field: Field) => boolean, base: Path = []): { field: Field; path: Path } | null {
  for (const field of fields) {
    const path = [...base, field.name];
    if (predicate(field)) return { field, path };
    if (field.type === "object") {
      const found = findField(field.fields, predicate, path);
      if (found) return found;
    }
  }
  return null;
}

/**
 * Couche éparse (saison, repli de langue) : une liste n'y existe qu'en entier. Avant d'écrire dans un élément d'une
 * liste encore héritée, on recopie la liste affichée dans la couche ; sinon l'élément modifié serait seul dans la
 * liste de la couche et les autres (photos, cartes…) disparaîtraient de cette version.
 * `layer` : chemin de la couche dans l'arbre ; `shown` : valeurs fusionnées affichées (calculées à la demande).
 */
export function adoptInheritedLists(tree: Values, layer: Path, path: Path, shown: () => unknown): Values {
  let next = tree;
  let merged: unknown;
  for (let i = 0; i < path.length; i++) {
    if (typeof path[i] !== "number") continue;
    const listPath = path.slice(0, i);
    if (Array.isArray(getIn(next, [...layer, ...listPath]))) continue;
    merged ??= shown();
    const inherited = getIn(merged, listPath);
    if (!Array.isArray(inherited)) continue;
    next = setIn(next, [...layer, ...listPath], structuredClone(inherited));
  }
  return next;
}
