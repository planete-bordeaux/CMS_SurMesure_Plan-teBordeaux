import type { Field } from "@/lib/config/schema";
import type { Path } from "@/lib/content/document";
import type { BoxHandle, StyleItem } from "@/lib/preview/protocol";
import { getIn } from "../form-state";
import { describePath } from "./paths";

/**
 * Style réglable d'un élément (repère `data-triaina-style="<chemin>"`, voir docs/EDITION-VISUELLE.md) : un champ-objet
 * dont chaque sous-champ devient une variable CSS `--triaina-<nom>` posée sur l'élément (nombre tel quel, texte tel
 * quel, vide = variable retirée : l'élément reprend son style d'origine), et un attribut `data-triaina-<nom>` de même
 * valeur (pratique pour les choix : `[data-triaina-fond="marine"]`). Le site décide de ce que fait chaque
 * variable dans sa feuille de style ; le CMS les pose pendant l'édition, le site les rend à la publication.
 *
 * Noms réservés (nombres avec min et max) : `taille` donne une poignée au coin de l'élément sélectionné (taille du texte
 * ou de la photo) ; `largeur` et `hauteur` des poignées au milieu du bord droit et du bord bas (taille du cadre, du
 * bloc de texte). Unité « px » : valeur en pixels ; sinon en % de la taille d'origine.
 */

export const RESIZE_FIELD = "taille";
export const BOX_FIELDS = { largeur: "x", hauteur: "y" } as const;
const NAME = /^[a-z][a-z0-9_-]{0,30}$/i;
// Noms des repères du CMS (data-triaina-item, -list…) : jamais réutilisés pour un réglage.
const RESERVED = new Set(["item", "list", "offset", "style", "edit"]);
const usable = (name: string) => NAME.test(name) && !RESERVED.has(name.toLowerCase());

export const splitDotted = (dotted: string): Path => dotted.split(".").map((part) => (/^\d+$/.test(part) ? Number(part) : part));

/** Champ de style désigné par un repère de la page, ou null s'il n'a pas la bonne forme. */
export function styleField(fields: Field[], path: Path): Extract<Field, { type: "object" }> | null {
  const field = describePath(fields, path)?.field;
  return field && field.type === "object" ? field : null;
}

/** Variables à poser pour le style `dotted` d'après les valeurs en cours. */
export function styleItem(fields: Field[], values: unknown, dotted: string, canResize: boolean): StyleItem | null {
  const path = splitDotted(dotted);
  const field = styleField(fields, path);
  if (!field) return null;
  const raw = getIn(values, path);
  const record = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const vars: Record<string, string | null> = {};
  for (const sub of field.fields) {
    if (!usable(sub.name) || sub.type === "object" || sub.type === "list") continue;
    const value = record[sub.name];
    vars[sub.name] = value === null || value === undefined || value === "" || typeof value === "object" ? null : String(value);
  }
  const size = field.fields.find((f) => f.name === RESIZE_FIELD && f.type === "number" && f.min !== undefined && f.max !== undefined);
  const item: StyleItem = { path: dotted, vars };
  if (canResize && size) {
    const current = record[RESIZE_FIELD];
    const fallback = typeof size.default === "number" ? size.default : 100;
    item.resize = { name: RESIZE_FIELD, min: size.min!, max: size.max!, value: typeof current === "number" ? current : fallback };
  }
  if (canResize) {
    const box: BoxHandle[] = [];
    for (const [name, axis] of Object.entries(BOX_FIELDS) as Array<[keyof typeof BOX_FIELDS, "x" | "y"]>) {
      const sub = field.fields.find((f) => f.name === name && f.type === "number" && f.min !== undefined && f.max !== undefined);
      if (!sub || sub.type !== "number") continue;
      const current = record[name];
      const px = String(sub.unit ?? "").trim().toLowerCase() === "px";
      const fallback = typeof sub.default === "number" ? sub.default : px ? null : 100;
      box.push({ name, axis, min: sub.min!, max: sub.max!, step: sub.step && sub.step > 0 ? sub.step : 1, px, value: typeof current === "number" ? current : fallback });
    }
    if (box.length) item.box = box;
  }
  return item;
}

/** Réglage reçu de la page (poignée) : valeur bornée par le champ, ou null si le champ n'existe pas. */
export function styleValue(fields: Field[], path: Path, name: string, value: number): number | null {
  const sub = styleField(fields, path)?.fields.find((f) => f.name === name && f.type === "number");
  if (!sub || !Number.isFinite(value)) return null;
  let next = Math.round(value);
  if (sub.min !== undefined) next = Math.max(sub.min, next);
  if (sub.max !== undefined) next = Math.min(sub.max, next);
  return next;
}
