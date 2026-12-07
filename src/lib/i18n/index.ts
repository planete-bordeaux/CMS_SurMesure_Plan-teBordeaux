import { fr } from "./fr";

/**
 * Traduction minimale et typée.
 *
 * Tous les textes d'interface vivent dans fr.ts. Pour traduire l'outil, il suffit
 * d'ajouter un dictionnaire de même forme et de choisir la langue ici.
 * - t("editor.save")                      → « Enregistrer »
 * - t("members.invited", { email })       → interpolation {email}
 * - tn("media.count", 3)                  → pluriel selon Intl.PluralRules (« 3 médias »)
 */

type Dict = typeof fr;
type PluralLeaf = { one: string; other: string };

type Paths<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string
    ? `${P}${K}`
    : T[K] extends PluralLeaf
      ? never
      : Paths<T[K], `${P}${K}.`>;
}[keyof T & string];

type PluralPaths<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string
    ? never
    : T[K] extends PluralLeaf
      ? `${P}${K}`
      : PluralPaths<T[K], `${P}${K}.`>;
}[keyof T & string];

export type MessageKey = Paths<Dict>;
export type PluralKey = PluralPaths<Dict>;
export type Vars = Record<string, string | number>;

export const LOCALE = "fr-FR";
const plural = new Intl.PluralRules(LOCALE);

function lookup(key: string): unknown {
  let node: unknown = fr;
  for (const part of key.split(".")) {
    if (node && typeof node === "object" && part in node) node = (node as Record<string, unknown>)[part];
    else return undefined;
  }
  return node;
}

function interpolate(message: string, vars?: Vars): string {
  if (!vars) return message;
  return message.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

export function t(key: MessageKey, vars?: Vars): string {
  const message = lookup(key);
  return typeof message === "string" ? interpolate(message, vars) : key;
}

export function tn(key: PluralKey, count: number, vars?: Vars): string {
  const leaf = lookup(key) as PluralLeaf | undefined;
  if (!leaf) return key;
  const form = plural.select(count) === "one" ? leaf.one : leaf.other;
  return interpolate(form, { count: new Intl.NumberFormat(LOCALE).format(count), ...vars });
}

const relative = new Intl.RelativeTimeFormat(LOCALE, { numeric: "auto" });
const UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

/** « à l'instant », « il y a 5 minutes », « hier »… */
export function formatRelative(date: Date | string | number, now: Date = new Date()): string {
  const seconds = (new Date(date).getTime() - now.getTime()) / 1000;
  if (Math.abs(seconds) < 45) return fr.time.justNow;
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size || unit === "minute") {
      return relative.format(Math.round(seconds / size), unit);
    }
  }
  return fr.time.justNow;
}

/** « 12 mars 2026 à 14:05 » */
export function formatDateTime(date: Date | string | number): string {
  return new Intl.DateTimeFormat(LOCALE, { dateStyle: "long", timeStyle: "short" }).format(new Date(date));
}

/** « 12 mars 2026 » */
export function formatDate(date: Date | string | number): string {
  return new Intl.DateTimeFormat(LOCALE, { dateStyle: "long" }).format(new Date(date));
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat(LOCALE).format(value);
}
