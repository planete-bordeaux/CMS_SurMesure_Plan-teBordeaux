import { parse, stringify } from "yaml";
import { humanize } from "./parse";

/**
 * Migration depuis Pages CMS : convertit un `.pages.yml` en `triaina.config.yml`.
 * Couvre les options utilisées par les sites Triaina existants (collections JSON,
 * listes repliables avec résumé, champs readonly/hidden, rich-text HTML, médias).
 * Les options sans équivalent sont signalées dans `notes`.
 */

export const PAGES_CMS_FILENAME = ".pages.yml";

type Loose = Record<string, unknown>;

const TYPE_MAP: Record<string, string> = {
  string: "string",
  text: "text",
  "rich-text": "richtext",
  code: "text",
  number: "number",
  boolean: "boolean",
  date: "date",
  image: "image",
  file: "file",
  object: "object",
  select: "select",
  uuid: "string",
  reference: "string",
};

const isObject = (v: unknown): v is Loose => typeof v === "object" && v !== null && !Array.isArray(v);

function convertField(raw: Loose, notes: string[], where: string): Loose {
  const name = String(raw.name ?? "champ");
  const sourceType = String(raw.type ?? "string");
  const type = TYPE_MAP[sourceType];
  if (!type) notes.push(`${where}.${name} : type « ${sourceType} » converti en texte.`);

  const base: Loose = { name };
  if (raw.label !== undefined && raw.label !== false) base.label = raw.label;
  if (raw.description) base.description = raw.description;
  if (raw.required) base.required = true;
  if (raw.readonly) base.readonly = true;
  if (raw.hidden) base.hidden = true;
  if (raw.default !== undefined) base.default = raw.default;
  if (isObject(raw.pattern) && typeof raw.pattern.regex === "string") base.pattern = raw.pattern.regex;
  else if (typeof raw.pattern === "string") base.pattern = raw.pattern;

  const options = isObject(raw.options) ? raw.options : {};
  let field: Loose = { ...base, type: type ?? "string" };

  if (type === "richtext") {
    field.format = options.format === "markdown" ? "markdown" : "html";
  }
  if (type === "select") {
    const values = Array.isArray(options.values) ? options.values : [];
    field.options = values.map((v) => (isObject(v) ? { value: v.value, label: v.label ?? String(v.value) } : v));
    if (!values.length) {
      field = { ...base, type: "string" };
      notes.push(`${where}.${name} : liste de choix vide, convertie en texte.`);
    }
  }
  if ((type === "image" || type === "file") && Array.isArray(options.extensions)) field.accept = options.extensions;
  if (type === "number") {
    if (typeof options.min === "number") field.min = options.min;
    if (typeof options.max === "number") field.max = options.max;
    if (typeof options.step === "number") field.step = options.step;
  }
  if (type === "object") {
    field.fields = (Array.isArray(raw.fields) ? raw.fields : []).filter(isObject).map((f) => convertField(f, notes, `${where}.${name}`));
  }

  // `list` de Pages CMS : le champ devient un élément de liste.
  if (raw.list) {
    const list = isObject(raw.list) ? raw.list : {};
    const { name: _name, label, description, ...item } = field;
    const wrapper: Loose = { name, ...(label !== undefined ? { label } : {}), ...(description ? { description } : {}), type: "list", item };
    delete item.required;
    if (typeof list.min === "number") wrapper.min = list.min;
    if (typeof list.max === "number") wrapper.max = list.max;
    const collapsible = isObject(list.collapsible) ? list.collapsible : null;
    if (collapsible && typeof collapsible.summary === "string") wrapper.summary = collapsible.summary;
    if (collapsible) wrapper.collapsed = collapsible.collapsed !== false;
    return wrapper;
  }
  return field;
}

export type Migration = { yaml: string; notes: string[] };

/**
 * Pages CMS n'a pas de notion de langue : les sites déclarent une entrée par langue
 * (« pages-fr », « pages-en »…). On les regroupe en une seule entrée multilingue
 * (`path: content/pages/{locale}`) quand leurs champs sont identiques.
 */
function mergeLocales(entries: Loose[], notes: string[]): { entries: Loose[]; locales: string[] } {
  const LOCALE = /^(.+?)[-_]([a-z]{2})$/;
  const groups = new Map<string, Array<{ entry: Loose; locale: string; template: string }>>();
  const order: Array<string | Loose> = [];

  for (const entry of entries) {
    const match = LOCALE.exec(String(entry.name));
    const locale = match?.[2];
    const path = String(entry.path);
    // La langue doit apparaître comme segment du chemin (dossier ou nom de fichier).
    const segment = locale ? new RegExp(`(^|/)${locale}(?=/|\\.[a-z]+$|$)`) : null;
    if (!match || !locale || !segment?.test(path)) {
      order.push(entry);
      continue;
    }
    const template = path.replace(segment, (_, sep: string) => `${sep}{locale}`);
    const key = `${match[1]}|${template}|${entry.type}|${entry.format ?? ""}`;
    if (!groups.has(key)) {
      groups.set(key, []);
      order.push(key);
    }
    groups.get(key)!.push({ entry, locale, template });
  }

  const locales: string[] = [];
  const out: Loose[] = [];
  for (const item of order) {
    if (typeof item !== "string") {
      out.push(item);
      continue;
    }
    const group = groups.get(item)!;
    const [first] = group;
    const sameFields = group.every((g) => JSON.stringify(g.entry.fields) === JSON.stringify(first!.entry.fields));
    if (group.length < 2 || !sameFields) {
      out.push(...group.map((g) => g.entry));
      continue;
    }
    for (const g of group) if (!locales.includes(g.locale)) locales.push(g.locale);
    const base = String(first!.entry.name).replace(LOCALE, "$1");
    const label = String(first!.entry.label ?? base).split(/\s+[—–-]\s+/)[0];
    out.push({ ...first!.entry, name: base, label, path: first!.template });
    notes.push(`${group.map((g) => g.entry.name).join(", ")} regroupés en « ${base} » (une entrée multilingue).`);
  }
  return { entries: out, locales };
}

/**
 * `builtSiteDir` : dossier du site généré versionné dans le dépôt (ex. « site ») ; s'il existe,
 * l'aperçu visuel est activé pour les contenus qui ont un champ « url ».
 */
export function convertPagesCms(source: string, siteName = "Mon site", options: { builtSiteDir?: string | null } = {}): Migration {
  const doc = parse(source) as Loose | null;
  if (!isObject(doc)) throw new Error("Fichier .pages.yml vide ou invalide.");
  const notes: string[] = [];

  let media: Loose | undefined;
  const rawMedia = Array.isArray(doc.media) ? doc.media[0] : doc.media;
  if (typeof rawMedia === "string") media = { dir: rawMedia, public_path: `/${rawMedia.replace(/^\/+/, "")}` };
  else if (isObject(rawMedia) && rawMedia.input) {
    media = { dir: String(rawMedia.input).replace(/^\/+|\/+$/g, ""), public_path: String(rawMedia.output ?? `/${rawMedia.input}`) };
  }
  if (Array.isArray(doc.media) && doc.media.length > 1) notes.push("Plusieurs dossiers média : seul le premier est repris.");

  const content = (Array.isArray(doc.content) ? doc.content : []).filter(isObject).map((entry) => {
    const name = String(entry.name).toLowerCase().replace(/[^a-z0-9_-]+/g, "-");
    const out: Loose = { name, label: entry.label ?? humanize(name), type: entry.type === "file" ? "file" : "collection", path: String(entry.path ?? "").replace(/\/+$/, "") };
    const format = String(entry.format ?? "");
    if (format === "json") out.format = "json";
    else if (format === "yaml") out.format = "yaml";
    else if (format.includes("frontmatter") || format === "" || format === "md") {
      if (out.type === "collection") out.format = "md";
    } else notes.push(`${name} : format « ${format} » non pris en charge, JSON supposé.`);

    const view = isObject(entry.view) ? entry.view : {};
    if (typeof view.primary === "string") out.label_field = view.primary;
    if (Array.isArray(view.fields)) out.view = { columns: view.fields };
    if (isObject(view.default) && typeof view.default.sort === "string") {
      out.view = { ...(out.view as Loose), sort: view.default.sort, order: view.default.order === "desc" ? "desc" : "asc" };
    }
    const operations = isObject(entry.operations) ? entry.operations : {};
    if (out.type === "collection") {
      out.create = operations.create !== false;
      out.delete = operations.delete !== false;
    }
    out.fields = (Array.isArray(entry.fields) ? entry.fields : []).filter(isObject).map((f) => convertField(f, notes, name));

    // Colonnes et tri doivent désigner des champs existants.
    const known = new Set((out.fields as Loose[]).map((f) => String(f.name)));
    if (isObject(out.view)) {
      const v = out.view as { columns?: string[]; sort?: string };
      if (v.columns) {
        const dropped = v.columns.filter((c) => !known.has(c.split(".")[0]!));
        if (dropped.length) notes.push(`${name} : colonnes ignorées (${dropped.join(", ")}).`);
        v.columns = v.columns.filter((c) => known.has(c.split(".")[0]!));
      }
      if (v.sort && !known.has(v.sort.split(".")[0]!)) {
        notes.push(`${name} : tri « ${v.sort} » ignoré.`);
        delete v.sort;
      }
    }
    if (typeof out.label_field === "string" && !known.has(out.label_field)) delete out.label_field;
    return out;
  });

  const { entries, locales } = mergeLocales(content, notes);
  const config: Loose = { site: { name: siteName, ...(locales.length ? { locales } : {}) } };
  if (media) config.media = media;

  // Aperçu visuel : les contenus qui portent leur propre adresse (« url ») s'affichent sur leur page.
  if (options.builtSiteDir) {
    config.preview = { dir: options.builtSiteDir };
    const withUrl = entries.filter((e) => Array.isArray(e.fields) && (e.fields as Loose[]).some((f) => f.name === "url" && f.type === "string"));
    for (const entry of withUrl) {
      const { fields, ...rest } = entry;
      for (const key of Object.keys(entry)) delete entry[key];
      Object.assign(entry, rest, { preview: "{url}", fields });
    }
    if (withUrl.length) notes.push(`Aperçu visuel activé (${withUrl.map((e) => e.label ?? e.name).join(", ")}) : pages lues dans ${options.builtSiteDir}/.`);
  }
  config.content = entries;

  const header = "# Configuration Triaina CMS — convertie automatiquement depuis .pages.yml (Pages CMS).\n";
  return { yaml: header + stringify(config, { lineWidth: 0 }), notes };
}
