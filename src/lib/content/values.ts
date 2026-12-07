import type { Field, ListField, ObjectField } from "@/lib/config/schema";
import type { Data, Operation, Path } from "./document";
import { isEmptyValue } from "@/lib/seasons/variants";

/**
 * Valeurs éditables d'un document, dérivées du schéma.
 *
 * - projectValues : ce que le formulaire affiche (champs connus seulement,
 *   valeurs par défaut pour les champs absents, index d'origine des éléments de liste).
 * - computeOperations : compare ce que l'éditeur renvoie à ce qui est dans le fichier
 *   et ne produit des opérations QUE pour les champs réellement modifiés.
 *   Les clés inconnues ne sont jamais touchées ; les champs readonly/hidden sont ignorés.
 */

/** Clé interne : index de l'élément dans la liste d'origine (pour conserver ses clés inconnues). */
export const ORIGIN = "__origin";
/** Clé interne : identifiant stable côté client (clé React). */
export const KEY = "__key";

export type Values = Record<string, unknown>;

export function isPlainObject(value: unknown): value is Data {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") {
    return Number.isNaN(a) && Number.isNaN(b);
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const other = b as unknown[];
    return a.length === other.length && a.every((item, i) => deepEqual(item, other[i]));
  }
  // Une clé à `undefined` vaut une clé absente (elle ne s'écrit pas dans le fichier).
  const ka = Object.keys(a as Data).filter((k) => (a as Data)[k] !== undefined);
  const kb = Object.keys(b as Data).filter((k) => (b as Data)[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => deepEqual((a as Data)[k], (b as Data)[k]));
}

/** Retire les clés internes (__origin, __key) d'une valeur. */
export function stripInternal<T>(value: T): T {
  if (Array.isArray(value)) return value.map(stripInternal) as T;
  if (isPlainObject(value)) {
    const out: Data = {};
    for (const [k, v] of Object.entries(value)) if (k !== ORIGIN && k !== KEY) out[k] = stripInternal(v);
    return out as T;
  }
  return value;
}

/** Valeur vide d'un champ (quand il est absent du fichier et sans valeur par défaut). */
export function emptyValue(field: Field): unknown {
  if (field.default !== undefined) return structuredClone(field.default);
  switch (field.type) {
    case "boolean":
      return false;
    case "number":
      return null;
    case "list":
      return [];
    case "object":
      return projectObject(undefined, field.fields);
    default:
      return "";
  }
}

/**
 * Projection « éparse » d'une couche saisonnière : seules les clés présentes existent
 * (un champ absent ou vide hérite du contenu commun), les champs masqués ou en lecture
 * seule sont conservés (ils voyagent avec une liste personnalisée).
 */
function projectSparse(raw: unknown, field: Field): unknown {
  if (raw === undefined) return undefined;
  if (field.type === "object") {
    if (!isPlainObject(raw)) return undefined;
    const out: Values = {};
    for (const child of field.fields) {
      const value = projectSparse(raw[child.name], child);
      if (value !== undefined) out[child.name] = value;
    }
    return out;
  }
  if (field.type === "list") {
    if (!Array.isArray(raw)) return undefined;
    return raw.map((item, index) =>
      field.item.type === "object" && isPlainObject(item) ? { ...(projectSparse(item, field.item) as Values), [ORIGIN]: index } : item,
    );
  }
  return raw;
}

export function projectField(raw: unknown, field: Field): unknown {
  if (field.sparse) return projectSparse(raw, field);
  if (field.type === "object") return projectObject(isPlainObject(raw) ? raw : undefined, field.fields);
  if (field.type === "list") {
    if (!Array.isArray(raw)) return emptyValue(field);
    return raw.map((item, index) => projectListItem(item, field, index));
  }
  if (raw === undefined) return emptyValue(field);
  return raw;
}

function projectListItem(item: unknown, list: ListField, index: number): unknown {
  if (list.item.type === "object") {
    return { ...(projectObject(isPlainObject(item) ? item : undefined, list.item.fields) as Data), [ORIGIN]: index };
  }
  return projectField(item, list.item);
}

export function projectObject(raw: Data | undefined, fields: Field[]): Values {
  const out: Values = {};
  for (const field of fields) {
    const value = projectField(raw?.[field.name], field);
    if (value !== undefined) out[field.name] = value;
  }
  return out;
}

/** Valeurs du formulaire pour un document. */
export function projectValues(data: Data, fields: Field[]): Values {
  return projectObject(data, fields);
}

// ——— Calcul des opérations d'écriture ———

export type Transform = (field: Field, value: unknown) => unknown;
const identity: Transform = (_field, value) => value;

function editable(field: Field) {
  return !field.readonly && !field.hidden;
}

/** Valeur nettoyée d'une couche saisonnière (mêmes règles que buildNew, mais éparse). */
function cleanSparse(value: unknown, field: Field, transform: Transform): unknown {
  if (field.type === "object") {
    if (!isPlainObject(value)) return value;
    const out: Data = {};
    for (const child of field.fields) {
      if (!(child.name in value) || value[child.name] === undefined) continue;
      out[child.name] = cleanSparse(value[child.name], child, transform);
    }
    return out;
  }
  if (field.type === "list") return Array.isArray(value) ? value.map((item) => cleanSparse(item, field.item, transform)) : value;
  return transform(field, stripInternal(value));
}

/** Un champ de masquage désactivé (false) est une absence, pas une valeur. */
function isSparseEmpty(value: unknown, field: Field): boolean {
  if (field.virtual === "hidden" || field.virtual === "independent") return value === false || isEmptyValue(value);
  return isEmptyValue(value);
}

/**
 * Différences d'une couche saisonnière : une valeur vide SUPPRIME la clé (retour au contenu commun),
 * une liste renseignée remplace la liste entière, les clés inconnues ne sont jamais touchées.
 */
function diffSparse(raw: unknown, submitted: unknown, field: Field, path: Path, ops: Operation[], transform: Transform) {
  if (field.type === "object") {
    const before = isPlainObject(raw) ? raw : undefined;
    const after = isPlainObject(submitted) ? submitted : {};
    for (const child of field.fields) {
      if (before?.[child.name] === undefined && after[child.name] === undefined) continue;
      diffSparse(before?.[child.name], after[child.name], child, [...path, child.name], ops, transform);
    }
    return;
  }
  if (deepEqual(stripInternal(projectSparse(raw, field)), stripInternal(submitted))) return;
  if (isSparseEmpty(submitted, field)) {
    if (raw !== undefined) ops.push({ path, remove: true });
    return;
  }
  ops.push({ path, value: cleanSparse(submitted, field, transform) });
}

function diffField(raw: unknown, submitted: unknown, field: Field, path: Path, ops: Operation[], transform: Transform) {
  if (field.sparse) return diffSparse(raw, submitted, field, path, ops, transform);
  if (!editable(field)) return;

  if (field.type === "object") {
    if (!isPlainObject(submitted)) return;
    diffObject(isPlainObject(raw) ? raw : undefined, submitted, field, path, ops, transform);
    return;
  }

  if (field.type === "list") {
    if (!Array.isArray(submitted)) return;
    diffList(Array.isArray(raw) ? raw : undefined, submitted, field, path, ops, transform);
    return;
  }

  if (submitted === undefined) return;
  if (!deepEqual(projectField(raw, field), submitted)) {
    ops.push({ path, value: transform(field, submitted) });
  }
}

function diffObject(
  raw: Data | undefined,
  submitted: Data,
  field: { fields: Field[] },
  path: Path,
  ops: Operation[],
  transform: Transform,
) {
  for (const child of field.fields) {
    if (!(child.name in submitted) && !child.sparse) continue;
    diffField(raw?.[child.name], submitted[child.name], child, [...path, child.name], ops, transform);
  }
}

function diffList(
  raw: unknown[] | undefined,
  submitted: unknown[],
  field: ListField,
  path: Path,
  ops: Operation[],
  transform: Transform,
) {
  const current = raw ?? [];
  const projected = projectField(raw, field);
  if (deepEqual(stripInternal(projected), stripInternal(submitted))) return;

  const itemIsObject = field.item.type === "object";
  const sameStructure =
    raw !== undefined &&
    submitted.length === current.length &&
    submitted.every((item, i) => !itemIsObject || (isPlainObject(item) && item[ORIGIN] === i));

  if (sameStructure) {
    // Même nombre d'éléments, même ordre : on descend champ par champ.
    submitted.forEach((item, i) => diffField(current[i], item, field.item, [...path, i], ops, transform));
    return;
  }

  // Ajout, suppression ou réordonnancement : on réécrit la liste entière,
  // en fusionnant chaque élément existant avec sa version d'origine.
  const next = submitted.map((item) => {
    if (itemIsObject && isPlainObject(item)) {
      const origin = item[ORIGIN];
      const source = typeof origin === "number" ? current[origin] : undefined;
      if (isPlainObject(source)) return mergeObject(source, item, field.item as ObjectField, transform);
      return buildNew(item, field.item, transform);
    }
    return buildNew(item, field.item, transform);
  });
  ops.push({ path, value: next });
}

/** Copie de `source` où seuls les champs éditables modifiés sont remplacés. */
function mergeObject(source: Data, submitted: Data, field: ObjectField, transform: Transform): Data {
  const ops: Operation[] = [];
  diffObject(source, submitted, field, [], ops, transform);
  const out = structuredClone(source);
  for (const op of ops) if (!op.remove) setPath(out, op.path, op.value);
  return out;
}

/** Nouvel élément : champs dans l'ordre du schéma, readonly à leur valeur par défaut. */
function buildNew(submitted: unknown, field: Field, transform: Transform): unknown {
  if (field.type === "object") {
    const out: Data = {};
    const source = isPlainObject(submitted) ? submitted : {};
    for (const child of field.fields) {
      const value = editable(child) ? source[child.name] : undefined;
      const built = value === undefined ? stripInternal(emptyValue(child)) : buildNew(value, child, transform);
      if (built !== undefined) out[child.name] = built;
    }
    return out;
  }
  if (field.type === "list") {
    return Array.isArray(submitted) ? submitted.map((item) => buildNew(item, field.item, transform)) : [];
  }
  return transform(field, stripInternal(submitted));
}

function setPath(target: Data, path: Path, value: unknown) {
  let node: Record<string | number, unknown> = target;
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i]!;
    if (typeof node[key] !== "object" || node[key] === null) node[key] = typeof path[i + 1] === "number" ? [] : {};
    node = node[key] as Record<string | number, unknown>;
  }
  node[path[path.length - 1]!] = value;
}

/**
 * Compare les valeurs soumises au contenu actuel du fichier et renvoie
 * la liste minimale d'opérations. `transform` nettoie les valeurs écrites
 * (HTML riche) : il n'est appliqué qu'aux valeurs effectivement modifiées.
 */
export function computeOperations(
  data: Data,
  submitted: Values,
  fields: Field[],
  transform: Transform = identity,
): Operation[] {
  const ops: Operation[] = [];
  diffObject(data, submitted, { fields }, [], ops, transform);
  return ops;
}

/** Nombre de champs modifiés entre deux jeux de valeurs (pour « 3 modifications »). */
export function countChanges(before: Values, after: Values, fields: Field[]): number {
  return computeOperations(stripInternal(before), after, fields).length;
}
