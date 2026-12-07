import type { Field } from "@/lib/config/schema";
import type { Path } from "./document";
import { deepEqual, isPlainObject, stripInternal, ORIGIN, type Values } from "./values";

/**
 * Fusion à trois versions pour les conflits d'enregistrement.
 *
 * base   : la version chargée dans l'éditeur,
 * mine   : ce que la personne veut enregistrer,
 * theirs : la version du dépôt, modifiée entre-temps par quelqu'un d'autre.
 *
 * Ce qui ne se chevauche pas fusionne automatiquement ; les champs modifiés
 * des deux côtés deviennent des conflits à trancher (par défaut : ma version).
 */

export type Conflict = {
  path: Path;
  labels: string[];
  field: Field;
  base: unknown;
  mine: unknown;
  theirs: unknown;
};

export type MergeResult = {
  merged: Values;
  conflicts: Conflict[];
  /** Nombre de champs repris automatiquement de la version distante. */
  autoMerged: number;
};

function mergeField(
  base: unknown,
  mine: unknown,
  theirs: unknown,
  field: Field,
  path: Path,
  labels: string[],
  conflicts: Conflict[],
  counter: { theirs: number },
): unknown {
  if (field.type === "object" && isPlainObject(mine) && isPlainObject(theirs)) {
    const b = isPlainObject(base) ? base : {};
    const out: Values = { ...theirs };
    for (const child of field.fields) {
      out[child.name] = mergeField(
        b[child.name],
        mine[child.name],
        theirs[child.name],
        child,
        [...path, child.name],
        [...labels, child.label],
        conflicts,
        counter,
      );
    }
    return out;
  }

  const sb = stripInternal(base);
  const sm = stripInternal(mine);
  const st = stripInternal(theirs);
  const mineChanged = !deepEqual(sm, sb);
  const theirsChanged = !deepEqual(st, sb);

  if (!mineChanged) {
    if (theirsChanged) counter.theirs++;
    return theirs;
  }
  if (!theirsChanged || deepEqual(sm, st)) {
    // Seule ma version a changé. Pour une liste, les index d'origine (__origin)
    // pointent vers la base : ils restent valides si la liste distante n'a pas bougé.
    return mine;
  }

  conflicts.push({ path, labels, field, base, mine, theirs });
  return field.type === "list" ? dropOrigins(mine) : mine;
}

/** Retire les index d'origine : les éléments seront traités comme nouveaux. */
function dropOrigins(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((item) => {
    if (!isPlainObject(item)) return item;
    const copy = { ...item };
    delete copy[ORIGIN];
    return copy;
  });
}

export function mergeThreeWay(base: Values, mine: Values, theirs: Values, fields: Field[]): MergeResult {
  const conflicts: Conflict[] = [];
  const counter = { theirs: 0 };
  const merged: Values = { ...theirs };
  for (const field of fields) {
    if (field.readonly || field.hidden) {
      merged[field.name] = theirs[field.name];
      continue;
    }
    merged[field.name] = mergeField(
      base[field.name],
      mine[field.name],
      theirs[field.name],
      field,
      [field.name],
      [field.label],
      conflicts,
      counter,
    );
  }
  return { merged, conflicts, autoMerged: counter.theirs };
}

/** Applique un choix de résolution (« mine » | « theirs ») à un chemin. */
export function resolveConflict(values: Values, conflict: Conflict, choice: "mine" | "theirs"): Values {
  const next = structuredClone(values);
  let node: Record<string | number, unknown> = next;
  for (let i = 0; i < conflict.path.length - 1; i++) node = node[conflict.path[i]!] as Record<string | number, unknown>;
  const value = choice === "mine" ? conflict.mine : conflict.theirs;
  node[conflict.path[conflict.path.length - 1]!] = conflict.field.type === "list" && choice === "mine" ? dropOrigins(value) : value;
  return next;
}
