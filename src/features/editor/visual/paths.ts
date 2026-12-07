import type { Field, ListField } from "@/lib/config/schema";
import type { Path } from "@/lib/content/document";

/** Élément de liste qui contient un champ (ex. textes[5] pour textes.5.texte). */
export type FieldGroup = { path: Path; list: ListField; index: number };

/** Retrouve la définition d'un champ et l'élément de liste qui le contient. */
export function describePath(fields: Field[], path: Path): { field: Field; group: FieldGroup | null } | null {
  let siblings: Field[] = fields;
  let field: Field | undefined;
  let group: FieldGroup | null = null;
  for (let k = 0; k < path.length; k++) {
    const segment = path[k];
    if (typeof segment === "number") {
      if (!field || field.type !== "list") return null;
      group = { path: path.slice(0, k + 1), list: field, index: segment };
      field = field.item;
      siblings = field.type === "object" ? field.fields : [];
      continue;
    }
    field = siblings.find((f) => f.name === segment);
    if (!field) return null;
    siblings = field.type === "object" ? field.fields : [];
  }
  return field ? { field, group } : null;
}

/** Clé de regroupement dans l'inspecteur : l'élément de liste, sinon le champ lui-même. */
export function groupKey(fields: Field[], path: Path): string {
  const described = describePath(fields, path);
  return (described?.group?.path ?? path).join(".");
}
