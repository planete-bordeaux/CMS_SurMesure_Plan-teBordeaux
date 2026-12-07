import type { Field } from "@/lib/config/schema";
import type { Data, Path } from "./document";
import { deepEqual, isPlainObject, projectField, projectObject, stripInternal, ORIGIN, type Values } from "./values";
import { fillTemplate, stripTags } from "./text";
import { t } from "@/lib/i18n";

/**
 * Différences lisibles, champ par champ, avec les libellés de la config.
 * Sert à l'historique (« SEO › Balise title : ancien → nouveau ») et aux conflits.
 */

export type FieldChange = {
  path: Path;
  /** Libellés du chemin : ["SEO", "Balise title"] ou ["Textes", "Bloc 1 — Titre", "Texte"]. */
  labels: string[];
  field: Field;
  kind: "added" | "removed" | "changed";
  before?: unknown;
  after?: unknown;
};

export type DocumentDiff = {
  changes: FieldChange[];
  /** Vrai si le fichier a changé en dehors des champs éditables (clés techniques). */
  otherChanges: boolean;
};

function itemLabel(field: Field, value: unknown, index: number): string {
  if (field.type === "list" && field.summary && isPlainObject(value)) {
    const label = fillTemplate(field.summary, value);
    if (label) return label;
  }
  if (field.type === "list" && field.item.type === "object" && isPlainObject(value)) {
    // À défaut de résumé, on prend le premier champ texte non vide.
    for (const child of field.item.fields) {
      const v = value[child.name];
      if (typeof v === "string" && v.trim() && (child.type === "string" || child.type === "text" || child.type === "richtext")) {
        return stripTags(v).slice(0, 60);
      }
    }
  }
  return t("fields.item", { index: index + 1 });
}

function walk(before: unknown, after: unknown, field: Field, path: Path, labels: string[], out: FieldChange[]) {
  if (field.type === "object") {
    const b = isPlainObject(before) ? before : {};
    const a = isPlainObject(after) ? after : {};
    for (const child of field.fields) {
      walk(b[child.name], a[child.name], child, [...path, child.name], [...labels, child.label], out);
    }
    return;
  }

  if (field.type === "list") {
    const b = Array.isArray(before) ? before : [];
    const a = Array.isArray(after) ? after : [];
    if (deepEqual(b, a)) return;
    if (field.item.type !== "object") {
      out.push({ path, labels, field, kind: "changed", before: b, after: a });
      return;
    }
    const length = Math.max(b.length, a.length);
    for (let i = 0; i < length; i++) {
      const label = itemLabel(field, a[i] ?? b[i], i);
      if (i >= b.length) out.push({ path: [...path, i], labels: [...labels, label], field: field.item, kind: "added", after: a[i] });
      else if (i >= a.length) out.push({ path: [...path, i], labels: [...labels, label], field: field.item, kind: "removed", before: b[i] });
      else walk(b[i], a[i], field.item, [...path, i], [...labels, label], out);
    }
    return;
  }

  if (deepEqual(before, after)) return;
  const empty = (v: unknown) => v === undefined || v === null || v === "";
  const kind = empty(before) ? "added" : empty(after) ? "removed" : "changed";
  out.push({ path, labels, field, kind, before, after });
}

/** Différences entre deux versions brutes d'un document (null = fichier absent). */
export function diffDocuments(before: Data | null, after: Data | null, fields: Field[]): DocumentDiff {
  const b = stripInternal(projectObject(before ?? undefined, fields));
  const a = stripInternal(projectObject(after ?? undefined, fields));
  const changes: FieldChange[] = [];
  for (const field of fields) {
    walk(b[field.name], a[field.name], field, [field.name], [field.label], changes);
  }
  const otherChanges = changes.length === 0 && !deepEqual(before, after);
  return { changes, otherChanges };
}

/** Différences entre deux jeux de valeurs de formulaire. */
export function diffValues(before: Values, after: Values, fields: Field[]): FieldChange[] {
  const changes: FieldChange[] = [];
  const b = stripInternal(before);
  const a = stripInternal(after);
  for (const field of fields) walk(b[field.name], a[field.name], field, [field.name], [field.label], changes);
  return changes;
}

// ——— Différences mot à mot (affichage) ———

export type WordSegment = { type: "equal" | "insert" | "delete"; text: string };

/** Diff mot à mot par plus longue sous-séquence commune (textes courts à moyens). */
export function diffWords(before: string, after: string): WordSegment[] {
  const a = before.split(/(\s+)/).filter(Boolean);
  const b = after.split(/(\s+)/).filter(Boolean);
  // Garde-fou : au-delà, on affiche simplement avant / après.
  if (a.length * b.length > 400_000) {
    return [
      { type: "delete", text: before },
      { type: "insert", text: after },
    ];
  }
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const out: WordSegment[] = [];
  const push = (type: WordSegment["type"], text: string) => {
    const last = out[out.length - 1];
    if (last?.type === type) last.text += text;
    else out.push({ type, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push("equal", a[i]!);
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) push("delete", a[i++]!);
    else push("insert", b[j++]!);
  }
  while (i < a.length) push("delete", a[i++]!);
  while (j < b.length) push("insert", b[j++]!);
  return out;
}

/** Valeur affichable d'un champ dans un diff. */
export function displayValue(field: Field, value: unknown): string {
  if (value === undefined || value === null || value === "") return "";
  if (field.type === "richtext" && typeof value === "string") return field.format === "html" ? stripTags(value) : value;
  if (field.type === "boolean") return value ? t("common.yes") : t("common.no");
  if (field.type === "select") {
    const option = field.options.find((o) => o.value === value);
    return option?.label ?? String(value);
  }
  if (Array.isArray(value)) return value.map((v) => (isPlainObject(v) ? JSON.stringify(stripInternal(v)) : String(v))).join(", ");
  if (isPlainObject(value)) {
    const clean = { ...value };
    delete clean[ORIGIN];
    return Object.values(clean)
      .filter((v) => typeof v === "string" && v)
      .map((v) => stripTags(v as string))
      .join(" · ");
  }
  return String(value);
}

export { projectField };
