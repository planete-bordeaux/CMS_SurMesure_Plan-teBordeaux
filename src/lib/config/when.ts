import type { Field } from "./schema";

/**
 * Champs conditionnels (`when`) : dans une liste de « blocs » (titre, texte, boutons, image…), chaque champ ne
 * concerne qu'un type de bloc. Un champ s'affiche (et peut être exigé) si les champs voisins ont l'une des valeurs.
 */
export function isShown(field: Field, siblings: unknown): boolean {
  if (!field.when) return true;
  const data = siblings && typeof siblings === "object" && !Array.isArray(siblings) ? (siblings as Record<string, unknown>) : {};
  return Object.entries(field.when).every(([key, allowed]) => allowed.some((value) => value === data[key]));
}

/** Champs à afficher d'un objet, compte tenu de ses valeurs. */
export function shownFields(fields: Field[], data: unknown): Field[] {
  return fields.filter((field) => !field.hidden && isShown(field, data));
}
