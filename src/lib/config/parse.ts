import { isMap, isScalar, isSeq, LineCounter, parseDocument, type Document, type Node } from "yaml";
import type { z } from "zod";
import {
  CONFIG_FILENAME,
  DEFAULT_MEDIA_ACCEPT,
  FIELD_TYPES,
  makeConfigSchema,
  type ContentEntry,
  type ContentFormat,
  type Field,
  type RawConfig,
  type RawField,
  type SiteConfig,
} from "./schema";
import { checkRelativePath } from "./paths";
import { DEFAULT_TIMEZONE } from "@/lib/seasons/resolve";

/** Couleurs proposées aux saisons qui n'en déclarent pas. */
/**
 * Profondeur maximale des champs. 8 permet, par exemple, une position libre { x, y } sur un bouton d'une liste de
 * boutons, dans un bloc d'une colonne regroupée dans un objet (colonnes › colonne_1 › bloc › boutons › bouton › decalage › x).
 */
export const MAX_DEPTH = 8;

export const SEASON_PALETTE = ["#7f9db4", "#d9a441", "#5e9c76", "#c0714f", "#8b78b5", "#b06a8a"];

/** Clés réservées d'un document saisonnier. */
const RESERVED_ROOT = ["seasons", "independent"];
const NEUTRAL_NEEDS_SEO = "Page principale neutre sans « seasons.seo: true » : les versions saisonnières n'auraient aucune adresse et ne s'afficheraient jamais.";
const RESERVED_NESTED = ["hidden", "hiddenFields"];

/**
 * Lecture et validation de `triaina.config.yml`.
 * Produit soit une config normalisée, soit un rapport d'erreurs lisible :
 * numéro de ligne, chemin humain (« content › pages › seo › title ») et suggestion.
 */

export type ConfigIssue = {
  severity: "error" | "warning";
  message: string;
  /** Chemin technique dans le YAML (clés et index). */
  path: Array<string | number>;
  /** Chemin lisible, avec les noms des contenus et des champs. */
  where: string;
  line?: number;
  column?: number;
};

export type ConfigResult =
  | { ok: true; config: SiteConfig; warnings: ConfigIssue[] }
  | { ok: false; issues: ConfigIssue[]; warnings: ConfigIssue[] };

type Path = Array<string | number>;

// ——— Suggestions (« Vouliez-vous dire … ? ») ———

/** Distance d'édition (une inversion de deux lettres compte pour 1 : « lable » → « label »). */
export function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
      }
    }
  }
  return d[a.length]![b.length]!;
}

export function suggest(input: string, candidates: readonly string[]): string | undefined {
  const lower = input.toLowerCase();
  let best: { value: string; distance: number } | undefined;
  for (const candidate of candidates) {
    const distance = editDistance(lower, candidate.toLowerCase());
    if (distance <= Math.max(1, Math.floor(candidate.length / 3)) && (!best || distance < best.distance)) {
      best = { value: candidate, distance };
    }
  }
  return best?.value;
}

/** Synonymes fréquents (Pages CMS, Decap…) vers nos types. */
const TYPE_ALIASES: Record<string, string> = {
  "rich-text": "richtext",
  rich_text: "richtext",
  markdown: "richtext",
  texte: "text",
  textarea: "text",
  checkbox: "boolean",
  bool: "boolean",
  integer: "number",
  datetime: "date",
  reference: "select",
  array: "list",
  group: "object",
};

const KNOWN_KEYS: Record<string, readonly string[]> = {
  root: ["site", "media", "preview", "seasons", "content"],
  site: ["name", "url", "preview_url", "locales", "default_locale", "locale_fallback"],
  seasons: ["file", "timezone", "list", "preview", "seo", "independent_path", "main_page"],
  season: ["id", "label", "color"],
  media: ["dir", "public_path", "max_size_mb", "accept"],
  entry: ["name", "label", "description", "type", "path", "format", "label_field", "create", "delete", "view", "preview", "group", "seasonal", "main_page", "promote", "fields"],
  promote: ["label", "file", "list", "match", "position", "max", "locales", "item"],
  field: [
    "name",
    "label",
    "type",
    "description",
    "required",
    "readonly",
    "hidden",
    "default",
    "placeholder",
    "min",
    "max",
    "pattern",
    "rows",
    "inline",
    "format",
    "step",
    "unit",
    "slider",
    "options",
    "accept",
    "upload",
    "dir",
    "collapsed",
    "fields",
    "summary",
    "item",
    "when",
  ],
  view: ["columns", "sort", "order"],
  preview: ["dir", "url"],
};

// ——— Localisation des erreurs dans le fichier ———

function nodeAt(doc: Document, path: Path): Node | undefined {
  let node: unknown = doc.contents;
  for (const key of path) {
    if (isMap(node)) node = node.get(key, true);
    else if (isSeq(node) && typeof key === "number") node = node.get(key, true);
    else return undefined;
    if (node === undefined) return undefined;
  }
  return node as Node;
}

function keyNodeAt(doc: Document, path: Path, key: string): Node | undefined {
  const parent = nodeAt(doc, path);
  if (!isMap(parent)) return undefined;
  const pair = parent.items.find((item) => isScalar(item.key) && item.key.value === key);
  return (pair?.key as Node | undefined) ?? undefined;
}

function locate(doc: Document, counter: LineCounter, path: Path, key?: string) {
  let node = key ? keyNodeAt(doc, path, key) : undefined;
  let probe = [...path];
  while (!node && probe.length >= 0) {
    node = nodeAt(doc, probe);
    if (node || probe.length === 0) break;
    probe = probe.slice(0, -1);
  }
  const offset = node?.range?.[0];
  if (offset === undefined) return {};
  const pos = counter.linePos(offset);
  return { line: pos.line, column: pos.col };
}

/** « content › pages › seo › title » : on remplace les index par les noms. */
function humanPath(raw: unknown, path: Path): string {
  const parts: string[] = [];
  let node: unknown = raw;
  for (const key of path) {
    const next = node && typeof node === "object" ? (node as Record<string | number, unknown>)[key] : undefined;
    if (typeof key === "number") {
      const name =
        next && typeof next === "object" && "name" in next && typeof next.name === "string" ? next.name : undefined;
      parts.push(name ?? `n°${key + 1}`);
    } else if (key !== "fields" && key !== "item") {
      parts.push(key);
    } else if (key === "item") {
      parts.push("élément");
    }
    node = next;
  }
  return parts.join(" › ") || "racine";
}

function valueAt(raw: unknown, path: Path): unknown {
  let node = raw;
  for (const key of path) {
    if (!node || typeof node !== "object") return undefined;
    node = (node as Record<string | number, unknown>)[key];
  }
  return node;
}

/** Quel jeu de clés connues s'applique à ce chemin ? */
function keySetFor(path: Path): readonly string[] {
  const last = path[path.length - 1];
  const beforeLast = path[path.length - 2];
  if (path.length === 0) return KNOWN_KEYS.root!;
  if (path.length === 1 && last === "site") return KNOWN_KEYS.site!;
  if (path.length === 1 && last === "media") return KNOWN_KEYS.media!;
  if (path.length === 1 && last === "preview") return KNOWN_KEYS.preview!;
  if (path.length === 1 && last === "seasons") return KNOWN_KEYS.seasons!;
  if (path.length === 3 && path[0] === "seasons" && path[1] === "list") return KNOWN_KEYS.season!;
  if (path.length === 2 && path[0] === "content") return KNOWN_KEYS.entry!;
  if (last === "view") return KNOWN_KEYS.view!;
  if (typeof last === "number" && beforeLast === "promote" && path.length === 4) return KNOWN_KEYS.promote!;
  if (typeof last === "number" && beforeLast === "fields") return KNOWN_KEYS.field!;
  if (last === "item") return KNOWN_KEYS.field!;
  return [];
}

// ——— Traduction des erreurs zod ———

function describeIssue(issue: z.core.$ZodIssue, raw: unknown): { message: string; key?: string; path: Path } {
  const path = issue.path as Path;
  const value = valueAt(raw, path);

  if (issue.code === "invalid_union" && "discriminator" in issue && issue.discriminator === "type") {
    const typePath = [...path];
    const actual = valueAt(raw, typePath);
    if (actual === undefined) return { message: "Le « type » du champ est obligatoire.", path: typePath };
    const hint = TYPE_ALIASES[String(actual)] ?? suggest(String(actual), FIELD_TYPES);
    return {
      message: `Type de champ inconnu « ${String(actual)} ».${hint ? ` Vouliez-vous dire « ${hint} » ?` : ""} Types acceptés : ${FIELD_TYPES.join(", ")}.`,
      path: typePath,
    };
  }

  if (issue.code === "invalid_type" && value === undefined) {
    const key = String(path[path.length - 1]);
    const custom = issue.message && !issue.message.startsWith("Entrée invalide") ? issue.message : undefined;
    if (key === "item") {
      return { message: "Une liste doit décrire son élément dans « item » (ex. item: { type: string }).", path };
    }
    return { message: custom ?? `La clé « ${key} » est obligatoire.`, path };
  }

  if (issue.code === "invalid_type") {
    const expected = { string: "un texte", number: "un nombre", boolean: "true ou false", array: "une liste", object: "un objet" }[
      issue.expected as string
    ];
    return { message: expected ? `Valeur invalide : ${expected} est attendu.` : issue.message, path };
  }

  return { message: issue.message, path };
}

// ——— Vérifications sémantiques (ce que le schéma ne peut pas exprimer) ———

const LABEL_FIELD_TYPES = new Set(["string", "text", "seo_title", "select", "number", "date", "email", "url"]);

function extensionFor(path: string): string | undefined {
  const match = path.match(/\.([a-z0-9]+)$/i);
  return match?.[1]?.toLowerCase();
}

export function formatFromExtension(ext: string | undefined): ContentFormat | undefined {
  if (ext === "json") return "json";
  if (ext === "yml" || ext === "yaml") return "yaml";
  if (ext === "md" || ext === "markdown") return "md";
  return undefined;
}

/** Résout un chemin de champ « seo.title » à travers les objets. */
export function resolveFieldPath(fields: Array<RawField | Field>, dotted: string): RawField | Field | undefined {
  let current: Array<RawField | Field> | undefined = fields;
  let found: RawField | Field | undefined;
  for (const part of dotted.split(".")) {
    found = current?.find((f) => f.name === part);
    if (!found) return undefined;
    current = found.type === "object" ? found.fields : undefined;
  }
  return found;
}

function semanticChecks(raw: RawConfig, push: (path: Path, message: string, severity?: "error" | "warning") => void) {
  const locales = raw.site.locales ?? [];
  if (raw.site.default_locale && !locales.includes(raw.site.default_locale)) {
    push(["site", "default_locale"], `La langue par défaut « ${raw.site.default_locale} » n'est pas dans site.locales.`);
  }

  if (raw.media) {
    const problem = checkRelativePath(raw.media.dir);
    if (problem) push(["media", "dir"], problem);
  }

  if (raw.preview?.dir !== undefined) {
    const dir = raw.preview.dir.replace(/\/+$/, "");
    const problem = dir ? checkRelativePath(dir) : "Indiquez le dossier du site généré (ex. site, dist).";
    if (problem) push(["preview", "dir"], problem);
  }

  // Module « Saisons » (facultatif).
  const seasonIds: string[] = [];
  if (raw.seasons) {
    const s = raw.seasons;
    if (s.file !== undefined) {
      const problem = checkRelativePath(s.file);
      if (problem) push(["seasons", "file"], problem);
      else if (!/\.json$/i.test(s.file)) push(["seasons", "file"], "Le calendrier des saisons est un fichier .json (ex. content/saisons.json).");
      else if (raw.content.some((e) => e.path === s.file)) push(["seasons", "file"], "Ce fichier est déjà un contenu : le calendrier a son propre fichier.");
    }
    if (s.timezone !== undefined) {
      try {
        new Intl.DateTimeFormat("en-CA", { timeZone: s.timezone });
      } catch {
        push(["seasons", "timezone"], `Fuseau horaire inconnu : « ${s.timezone} » (ex. Europe/Paris).`);
      }
    }
    const seen = new Set<string>();
    s.list.forEach((season, i) => {
      if (seen.has(season.id)) push(["seasons", "list", i, "id"], `La saison « ${season.id} » est déclarée deux fois.`);
      else if (RESERVED_ROOT.includes(season.id)) push(["seasons", "list", i, "id"], `« ${season.id} » est un nom réservé : choisissez un autre identifiant.`);
      seen.add(season.id);
      seasonIds.push(season.id);
    });
    if (s.preview !== undefined) {
      for (const [, key] of s.preview.matchAll(/\{([^}]*)\}/g)) {
        if (!["url", "season", "locale"].includes(key!)) push(["seasons", "preview"], `« {${key}} » n'est pas reconnu : utilisez {url}, {season} ou {locale}.`);
      }
    }
    if (s.independent_path !== undefined) {
      for (const [, key] of s.independent_path.matchAll(/\{([^}]*)\}/g)) {
        if (!["url", "season"].includes(key!)) push(["seasons", "independent_path"], `« {${key}} » n'est pas reconnu : utilisez {season} et {url}.`);
      }
      if (!s.independent_path.includes("{season}")) push(["seasons", "independent_path"], "L'adresse d'une version indépendante doit contenir {season} (ex. /{season}{url}).");
    }
    if (!raw.content.some((e) => e.seasonal)) {
      push(["seasons"], "Aucun contenu n'est saisonnier : ajoutez « seasonal: true » aux contenus qui changent selon la saison.", "warning");
    }
    // Page principale neutre sans adresses par saison : les variantes ne seraient visibles nulle part.
    const neutralWithoutUrls = (value: string | undefined) => value === "neutral" && !s.seo;
    if (neutralWithoutUrls(s.main_page)) push(["seasons", "main_page"], NEUTRAL_NEEDS_SEO, "warning");
    raw.content.forEach((entry, i) => {
      if (entry.seasonal && neutralWithoutUrls(entry.main_page)) push(["content", i, "main_page"], NEUTRAL_NEEDS_SEO, "warning");
    });
  }
  if (raw.site.locale_fallback && (raw.site.locales?.length ?? 0) < 2) {
    push(["site", "locale_fallback"], "« locale_fallback » n'a d'effet qu'avec au moins deux langues (site.locales).", "warning");
  }

  let usesMedia = false;
  const entryNames = new Set<string>();
  const entryPaths = new Map<string, string>();

  raw.content.forEach((entry, i) => {
    const at = (...rest: Path): Path => ["content", i, ...rest];

    if (entryNames.has(entry.name)) push(at("name"), `Le nom « ${entry.name} » est déjà utilisé par un autre contenu.`);

    if (entry.seasonal) {
      if (!raw.seasons) {
        push(at("seasonal"), "« seasonal: true » exige le bloc « seasons » (liste des saisons du site) à la racine du fichier.");
      } else {
        for (const [f, field] of entry.fields.entries()) {
          if (RESERVED_ROOT.includes(field.name)) push(at("fields", f, "name"), `« ${field.name} » est un nom réservé dans un contenu saisonnier.`);
          else if (seasonIds.includes(field.name)) push(at("fields", f, "name"), `Le champ « ${field.name} » porte le nom d'une saison : renommez-le.`);
        }
        const format = entry.format ?? formatFromExtension(extensionFor(entry.path.replaceAll("{locale}", "xx")));
        if (format === "md") push(at("seasonal"), "Le corps d'un fichier Markdown ne varie pas selon la saison : seuls les champs du frontmatter sont saisonniers.", "warning");
      }
    }

    if (entry.main_page && !entry.seasonal) push(at("main_page"), "« main_page » ne sert qu'à un contenu saisonnier (seasonal: true) : il est ignoré ici.", "warning");

    if (typeof entry.preview === "string") {
      // Chaque {clé} doit être {locale}, {slug} ou un champ du contenu.
      for (const [, key] of entry.preview.matchAll(/\{(?:fields\.)?([^}]+)\}/g)) {
        if (key === "locale" || key === "slug" || resolveFieldPath(entry.fields, key!)) continue;
        push(at("preview"), `« {${key}} » ne correspond à aucun champ (utilisez {locale}, {slug} ou un nom de champ).${hintField(entry.fields, key!)}`);
      }
      if (!/^[/{]/.test(entry.preview)) push(at("preview"), "L'adresse d'aperçu doit commencer par « / » (ex. /{locale}/{slug}) ou par un champ (ex. {url}).");
    }
    // Mettre en avant : le fichier cible doit être un contenu déclaré, la liste un champ « list » d'objets.
    entry.promote?.forEach((promotion, p) => {
      const where = (...rest: Path): Path => at("promote", p, ...rest);
      if (!(promotion.match in promotion.item)) push(where("match"), `« ${promotion.match} » doit être l'un des champs de « item ».`);
      const locales = promotion.file.includes("{locale}") ? (promotion.locales ?? raw.site.locales ?? []) : [undefined];
      for (const locale of locales) {
        const target = promotion.file.replaceAll("{locale}", locale ?? "");
        const owner = raw.content.find((other) =>
          other.type === "file"
            ? (locale ? other.path.replaceAll("{locale}", locale) : other.path) === target
            : target.startsWith(`${locale ? other.path.replaceAll("{locale}", locale) : other.path}/`.replace(/\/+\//g, "/")),
        );
        if (!owner) {
          push(where("file"), `« ${target} » ne correspond à aucun contenu déclaré.`);
          continue;
        }
        const list = promotion.list.split(".").reduce<RawField | undefined>(
          (field, part, n) => (n === 0 ? owner.fields.find((f) => f.name === part) : field?.type === "object" ? field.fields.find((f) => f.name === part) : undefined),
          undefined,
        );
        if (list?.type !== "list" || list.item.type !== "object") {
          push(where("list"), `« ${promotion.list} » n'est pas une liste d'objets de « ${owner.name} ».`);
          continue;
        }
        const itemFields = list.item.fields;
        for (const key of Object.keys(promotion.item)) {
          if (!itemFields.some((f) => f.name === key)) push(where("item", key), `« ${key} » n'est pas un champ des éléments de « ${promotion.list} ».`);
        }
      }
    });
    entryNames.add(entry.name);

    const pathProblem = checkRelativePath(entry.path.replaceAll("{locale}", "fr"));
    if (pathProblem) push(at("path"), pathProblem);
    if (entry.path === CONFIG_FILENAME) push(at("path"), "Le fichier de configuration ne peut pas être un contenu.");

    const placeholders: string[] = entry.path.match(/\{[^}]*\}/g) ?? [];
    for (const placeholder of placeholders) {
      if (placeholder !== "{locale}") {
        push(at("path"), `Variable inconnue ${placeholder} dans le chemin. Seule {locale} est autorisée.`);
      }
    }
    if (placeholders.includes("{locale}") && locales.length === 0) {
      push(at("path"), "Le chemin utilise {locale} : déclarez les langues dans site.locales (ex. [fr, en]).");
    }

    const ext = extensionFor(entry.path.replaceAll("{locale}", "xx"));
    if (entry.type === "collection") {
      if (ext && formatFromExtension(ext)) {
        push(at("path"), "Une collection pointe vers un dossier, pas vers un fichier : retirez l'extension du chemin.");
      }
    } else {
      const inferred = formatFromExtension(ext);
      if (!inferred) {
        push(at("path"), "Un fichier unique doit se terminer par .json, .yml ou .md.");
      } else if (entry.format && entry.format !== inferred) {
        push(at("format"), `Le format « ${entry.format} » ne correspond pas à l'extension .${ext} du fichier.`);
      }
      if (entry.create || entry.delete) {
        push(at("type"), "« create » et « delete » ne s'appliquent qu'aux collections.", "warning");
      }
    }

    const normalizedPath = entry.path;
    const previous = entryPaths.get(normalizedPath);
    if (previous) push(at("path"), `Ce chemin est déjà utilisé par « ${previous} ».`, "warning");
    entryPaths.set(normalizedPath, entry.name);

    if (entry.label_field) {
      const target = resolveFieldPath(entry.fields, entry.label_field);
      if (!target) {
        push(at("label_field"), `Le champ « ${entry.label_field} » n'existe pas dans « fields ».${hintField(entry.fields, entry.label_field)}`);
      } else if (!LABEL_FIELD_TYPES.has(target.type)) {
        push(at("label_field"), `« ${entry.label_field} » est de type ${target.type} : choisissez un champ texte.`);
      }
    }
    entry.view?.columns?.forEach((column, c) => {
      if (!resolveFieldPath(entry.fields, column)) {
        push(at("view", "columns", c), `La colonne « ${column} » ne correspond à aucun champ.${hintField(entry.fields, column)}`);
      }
    });
    if (entry.view?.sort && !resolveFieldPath(entry.fields, entry.view.sort)) {
      push(at("view", "sort"), `Le tri « ${entry.view.sort} » ne correspond à aucun champ.`);
    }

    // Renvoie vrai si un champ (même imbriqué) utilise des médias.
    const walk = (fields: RawField[], base: Path, depth: number): boolean => {
      const names = new Set<string>();
      let media = false;
      fields.forEach((field, f) => {
        const fieldPath = [...base, f];
        if (names.has(field.name)) push([...fieldPath, "name"], `Le champ « ${field.name} » est déclaré deux fois.`);
        names.add(field.name);
        if (checkField(field, fieldPath, depth)) media = true;
      });
      return media;
    };

    const checkField = (field: RawField, fieldPath: Path, depth: number): boolean => {
      let media = field.type === "image" || field.type === "file";
      if (depth > MAX_DEPTH) push(fieldPath, `Trop de niveaux imbriqués (${MAX_DEPTH} maximum).`);
      if (entry.seasonal && raw.seasons && depth > 1 && RESERVED_NESTED.includes(field.name)) {
        push([...fieldPath, "name"], `« ${field.name} » est un nom réservé dans un contenu saisonnier (masquage d'objets).`);
      }
      if (field.min !== undefined && field.max !== undefined && field.min > field.max) {
        push([...fieldPath, "min"], "« min » est supérieur à « max ».");
      }
      if (field.type === "select" && field.default !== undefined) {
        const values = field.options.map((o) => (typeof o === "object" ? o.value : o));
        if (!values.includes(field.default as string | number)) {
          push([...fieldPath, "default"], `La valeur par défaut « ${String(field.default)} » ne fait pas partie des options.`);
        }
      }
      if (field.type === "object" && walk(field.fields, [...fieldPath, "fields"], depth + 1)) media = true;
      if (field.type === "list" && checkField(field.item, [...fieldPath, "item"], depth + 1)) media = true;
      return media;
    };

    if (walk(entry.fields, at("fields"), 1)) usesMedia = true;
  });

  if (usesMedia && !raw.media) {
    push(["content"], "Des champs image ou fichier sont déclarés : ajoutez une section « media » (dir, public_path).");
  }
}

function hintField(fields: RawField[], name: string): string {
  const hint = suggest(name, fields.map((f) => f.name));
  return hint ? ` Vouliez-vous dire « ${hint} » ?` : "";
}

// ——— Normalisation ———

export function humanize(name: string): string {
  const spaced = name.replace(/[_-]+/g, " ").trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function normalizeField(field: RawField): Field {
  const common = {
    name: field.name,
    label: field.label ?? humanize(field.name),
    description: field.description,
    required: field.required ?? false,
    readonly: field.readonly ?? false,
    hidden: field.hidden ?? false,
    default: field.default,
    placeholder: field.placeholder,
    min: field.min,
    max: field.max,
    pattern: field.pattern,
    ...(field.when ? { when: Object.fromEntries(Object.entries(field.when).map(([key, value]) => [key, Array.isArray(value) ? value : [value]])) } : {}),
  };
  switch (field.type) {
    case "richtext":
      return { ...common, type: "richtext", inline: field.inline, format: field.format ?? "html" };
    case "select":
      return {
        ...common,
        type: "select",
        options: field.options.map((o) =>
          typeof o === "object" ? { value: o.value, label: o.label, ...(o.color ? { color: o.color } : {}) } : { value: o, label: String(o) },
        ),
      };
    case "object":
      return { ...common, type: "object", collapsed: field.collapsed ?? false, fields: field.fields.map(normalizeField) };
    case "list":
      return {
        ...common,
        type: "list",
        summary: field.summary,
        collapsed: field.collapsed ?? true,
        // Élément sans nom ni libellé (liste de textes, ordre des sections…) : « Élément » plutôt que « Item ».
        item: normalizeField(field.item.label || field.item.name !== "item" ? field.item : { ...field.item, label: "Élément" }),
      };
    case "text":
      return { ...common, type: "text", rows: field.rows };
    case "number":
      return { ...common, type: "number", step: field.step, ...(field.unit ? { unit: field.unit } : {}), ...(field.slider ? { slider: true } : {}) };
    case "image":
    case "file":
      return { ...common, type: field.type, accept: field.accept, dir: field.dir };
    case "string":
    case "url":
      return { ...common, type: field.type, ...(field.upload !== undefined ? { upload: field.upload } : {}), ...(field.accept ? { accept: field.accept } : {}) };
    default:
      return { ...common, type: field.type };
  }
}

function normalize(raw: RawConfig): SiteConfig {
  return {
    site: {
      name: raw.site.name,
      url: raw.site.url,
      preview_url: raw.site.preview_url,
      locales: raw.site.locales ?? [],
      default_locale: raw.site.default_locale ?? raw.site.locales?.[0],
      locale_fallback: raw.site.locale_fallback ?? false,
    },
    seasons: raw.seasons
      ? {
          file: raw.seasons.file ?? "content/saisons.json",
          timezone: raw.seasons.timezone ?? DEFAULT_TIMEZONE,
          list: raw.seasons.list.map((s, i) => ({ id: s.id, label: s.label, color: s.color ?? SEASON_PALETTE[i % SEASON_PALETTE.length]! })),
          preview: raw.seasons.preview,
          seo: raw.seasons.seo ?? false,
          independentPath: raw.seasons.independent_path ?? "/{season}{url}",
          mainPage: raw.seasons.main_page ?? "season",
        }
      : undefined,
    media: raw.media
      ? {
          dir: raw.media.dir.replace(/\/+$/, ""),
          public_path: raw.media.public_path.replace(/\/+$/, "") || "/",
          max_size_mb: raw.media.max_size_mb ?? 10,
          accept: (raw.media.accept ?? DEFAULT_MEDIA_ACCEPT).map((e) => e.toLowerCase().replace(/^\./, "")),
        }
      : undefined,
    preview: raw.preview
      ? { dir: raw.preview.dir?.replace(/\/+$/, "") || undefined, url: raw.preview.url?.replace(/\/+$/, "") }
      : undefined,
    content: raw.content.map((entry): ContentEntry => {
      const format =
        entry.format ?? formatFromExtension(extensionFor(entry.path.replaceAll("{locale}", "xx"))) ?? "json";
      const fields = entry.fields.map(normalizeField);
      // Markdown : le corps du fichier est un champ « body » (ajouté s'il n'est pas déclaré).
      if (format === "md" && !fields.some((f) => f.name === "body")) {
        fields.push({
          name: "body",
          label: "Contenu",
          type: "richtext",
          format: "markdown",
          required: false,
          readonly: false,
          hidden: false,
        });
      }
      const firstText = fields.find((f) => LABEL_FIELD_TYPES.has(f.type))?.name;
      return {
        name: entry.name,
        label: entry.label ?? humanize(entry.name),
        description: entry.description,
        type: entry.type,
        path: entry.path.replace(/\/+$/, ""),
        format,
        localized: entry.path.includes("{locale}"),
        label_field: entry.label_field ?? firstText,
        create: entry.type === "collection" ? (entry.create ?? false) : false,
        delete: entry.type === "collection" ? (entry.delete ?? false) : false,
        view: {
          columns: entry.view?.columns ?? (entry.label_field ?? firstText ? [entry.label_field ?? firstText!] : []),
          sort: entry.view?.sort,
          order: entry.view?.order ?? "asc",
        },
        preview: typeof entry.preview === "string" ? entry.preview : undefined,
        ...(entry.group ? { group: entry.group.replace(/\s*\/\s*/g, " / ") } : {}),
        seasonal: Boolean(entry.seasonal && raw.seasons),
        ...(entry.main_page && entry.seasonal && raw.seasons ? { mainPage: entry.main_page } : {}),
        ...(entry.promote?.length
          ? {
              promote: entry.promote.map((p) => ({
                label: p.label,
                file: p.file,
                list: p.list,
                match: p.match,
                position: p.position ?? "start",
                ...(p.max ? { max: p.max } : {}),
                ...(p.locales ? { locales: p.locales } : {}),
                item: Object.fromEntries(Object.entries(p.item).map(([k, v]) => [k, Array.isArray(v) ? v : [v]])),
              })),
            }
          : {}),
        fields,
      };
    }),
  };
}

// ——— Point d'entrée ———

export function parseConfig(source: string): ConfigResult {
  const counter = new LineCounter();
  const doc = parseDocument(source, { lineCounter: counter, prettyErrors: false, uniqueKeys: true });

  const issues: ConfigIssue[] = [];
  const warnings: ConfigIssue[] = [];

  if (doc.errors.length > 0) {
    for (const error of doc.errors) {
      const pos = error.linePos?.[0] ?? counter.linePos(error.pos[0]);
      issues.push({
        severity: "error",
        message: `Syntaxe YAML invalide : ${translateYamlError(error.code, error.message)}`,
        path: [],
        where: "fichier",
        line: pos?.line,
        column: pos?.col,
      });
    }
    return { ok: false, issues, warnings };
  }

  const raw: unknown = doc.toJS();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ok: false,
      warnings,
      issues: [{ severity: "error", message: "Le fichier est vide ou n'est pas un objet YAML.", path: [], where: "fichier", line: 1 }],
    };
  }

  const push = (severity: "error" | "warning", path: Path, message: string, key?: string) => {
    const target = severity === "error" ? issues : warnings;
    target.push({ severity, message, path, where: humanPath(raw, path), ...locate(doc, counter, path, key) });
  };

  // 1) Schéma strict : les clés inconnues deviennent des avertissements.
  const strict = makeConfigSchema(true).safeParse(raw);
  if (!strict.success) {
    for (const issue of strict.error.issues) {
      if (issue.code === "unrecognized_keys") {
        const path = issue.path as Path;
        for (const key of issue.keys) {
          const hint = suggest(key, keySetFor(path));
          push("warning", [...path, key], `Clé inconnue « ${key} », elle sera ignorée.${hint ? ` Vouliez-vous dire « ${hint} » ?` : ""}`, key);
        }
      } else {
        const { message, path } = describeIssue(issue, raw);
        push("error", path, message);
      }
    }
  }

  if (issues.length > 0) return { ok: false, issues: dedupe(issues), warnings };

  // 2) Schéma souple (clés inconnues retirées), puis vérifications sémantiques.
  const parsed = makeConfigSchema(false).safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const { message, path } = describeIssue(issue, raw);
      push("error", path, message);
    }
    return { ok: false, issues: dedupe(issues), warnings };
  }

  semanticChecks(parsed.data, (path, message, severity = "error") => push(severity, path, message));
  if (issues.length > 0) return { ok: false, issues: dedupe(issues), warnings };

  return { ok: true, config: normalize(parsed.data), warnings };
}

function dedupe(list: ConfigIssue[]): ConfigIssue[] {
  const seen = new Set<string>();
  return list
    .filter((issue) => {
      const key = `${issue.path.join(".")}|${issue.message}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
}

function translateYamlError(code: string, fallback: string): string {
  const messages: Record<string, string> = {
    DUPLICATE_KEY: "clé en double.",
    BAD_INDENT: "indentation incorrecte.",
    MISSING_CHAR: "caractère manquant (guillemet, crochet ou accolade non fermé).",
    MULTILINE_IMPLICIT_KEY: "clé sur plusieurs lignes : vérifiez l'indentation et les « : ».",
    BLOCK_AS_IMPLICIT_KEY: "structure inattendue : vérifiez l'indentation.",
    TAB_AS_INDENT: "tabulation utilisée pour indenter : utilisez des espaces.",
    UNEXPECTED_TOKEN: "caractère inattendu.",
    BAD_SCALAR_START: "valeur mal formée : entourez-la de guillemets.",
  };
  return messages[code] ?? fallback.split("\n")[0]!;
}
