import { Document as YamlDocument, isMap, isScalar, parseDocument as parseYaml, Scalar, type Document } from "yaml";
import type { ContentFormat } from "@/lib/config/schema";

/**
 * Lecture / écriture des fichiers de contenu (JSON, YAML, Markdown + frontmatter).
 *
 * Règle d'or : on modifie le fichier « à la chirurgie ». Seules les valeurs
 * changées sont réécrites ; les clés inconnues, l'ordre des clés, l'indentation,
 * les commentaires YAML et le retour à la ligne final sont conservés.
 */

export type Path = Array<string | number>;
/** Écrire `value` à `path`, ou (remove) supprimer la clé et nettoyer les objets devenus vides. */
export type Operation = { path: Path; value?: unknown; remove?: boolean };
export type Data = Record<string, unknown>;

export type TextStyle = {
  eol: "\n" | "\r\n";
  finalNewline: boolean;
};

export type ParsedDocument =
  | { format: "json"; data: Data; style: TextStyle & { indent: string; asciiOnly: boolean } }
  | { format: "yaml"; data: Data; doc: Document; style: TextStyle & { indent: number } }
  | {
      format: "md";
      data: Data;
      doc: Document | null;
      body: string;
      /** Texte brut d'origine du frontmatter (conservé tel quel s'il ne change pas). */
      frontmatter: string | null;
      style: TextStyle & { indent: number };
    };

/** Nom du champ qui porte le corps d'un fichier Markdown. */
export const MARKDOWN_BODY = "body";

export class ContentParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContentParseError";
  }
}

const decoder = new TextDecoder("utf-8");
const encoder = new TextEncoder();

export function decodeText(bytes: Uint8Array): string {
  const text = decoder.decode(bytes);
  // Retire l'éventuel BOM UTF-8.
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

export function encodeText(text: string): Uint8Array {
  return encoder.encode(text);
}

function detectStyle(text: string): TextStyle {
  return { eol: text.includes("\r\n") ? "\r\n" : "\n", finalNewline: /\n$/.test(text) };
}

function detectJsonIndent(text: string): string {
  const match = text.match(/^[{[][^\S\r\n]*\r?\n([ \t]+)\S/m);
  return match?.[1] ?? (text.trim().includes("\n") ? "  " : "");
}

function detectYamlIndent(text: string): number {
  const match = text.match(/^[^\s#-][^\n]*:\s*\r?\n( +)\S/m);
  const size = match?.[1]?.length ?? 2;
  return size >= 1 && size <= 8 ? size : 2;
}

function isPlainObject(value: unknown): value is Data {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const FRONTMATTER = /^---[^\S\r\n]*\r?\n([\s\S]*?)\r?\n---[^\S\r\n]*(?:\r?\n|$)/;

export function parseContent(text: string, format: ContentFormat): ParsedDocument {
  const style = detectStyle(text);

  if (format === "json") {
    let data: unknown;
    try {
      data = text.trim() === "" ? {} : JSON.parse(text);
    } catch (error) {
      throw new ContentParseError(`Fichier JSON invalide : ${(error as Error).message}`);
    }
    if (!isPlainObject(data)) throw new ContentParseError("Le fichier JSON doit contenir un objet { … }.");
    // Fichier écrit avec des échappements \uXXXX et sans caractère non ASCII : on garde ce style.
    const asciiOnly = /\\u[0-9a-f]{4}/i.test(text) && !/[^\x00-\x7f]/.test(text);
    return { format, data, style: { ...style, indent: detectJsonIndent(text), asciiOnly } };
  }

  if (format === "yaml") {
    const doc = parseYaml(text, { keepSourceTokens: false });
    if (doc.errors.length) throw new ContentParseError(`Fichier YAML invalide : ${doc.errors[0]!.message.split("\n")[0]}`);
    const data = doc.toJS() ?? {};
    if (!isPlainObject(data)) throw new ContentParseError("Le fichier YAML doit contenir des clés (objet).");
    return { format, data, doc, style: { ...style, indent: detectYamlIndent(text) } };
  }

  // Markdown : frontmatter YAML facultatif + corps.
  const match = FRONTMATTER.exec(text);
  const frontmatter = match ? match[1]! : null;
  const body = match ? text.slice(match[0].length) : text;
  let doc: Document | null = null;
  let data: Data = {};
  if (frontmatter !== null) {
    doc = parseYaml(frontmatter);
    if (doc.errors.length) throw new ContentParseError(`Frontmatter invalide : ${doc.errors[0]!.message.split("\n")[0]}`);
    const js = doc.toJS() ?? {};
    if (!isPlainObject(js)) throw new ContentParseError("Le frontmatter doit contenir des clés (objet).");
    data = js;
  }
  return {
    format,
    data: { ...data, [MARKDOWN_BODY]: body },
    doc,
    body,
    frontmatter,
    style: { ...style, indent: frontmatter ? detectYamlIndent(frontmatter) : 2 },
  };
}

// ——— Application des opérations ———

function cloneDeep<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

/** Écrit `value` à `path` en conservant l'ordre des clés existantes. */
export function setIn(target: Data | unknown[], path: Path, value: unknown): void {
  let node: Data | unknown[] = target;
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i]!;
    const nextKey = path[i + 1]!;
    const record = node as Record<string | number, unknown>;
    if (typeof record[key] !== "object" || record[key] === null) {
      record[key] = typeof nextKey === "number" ? [] : {};
    }
    node = record[key] as Data | unknown[];
  }
  (node as Record<string | number, unknown>)[path[path.length - 1]!] = value;
}

/** Supprime la clé à `path`, puis les objets parents devenus vides (jamais un élément de liste). */
export function removeIn(target: Data | unknown[], path: Path): void {
  const chain: Array<Data | unknown[]> = [target];
  for (let i = 0; i < path.length - 1; i++) {
    const child = (chain[i] as Record<string | number, unknown>)[path[i]!];
    if (typeof child !== "object" || child === null) return;
    chain.push(child as Data | unknown[]);
  }
  const last = path[path.length - 1]!;
  const parent = chain[chain.length - 1]!;
  if (Array.isArray(parent)) return;
  delete (parent as Record<string | number, unknown>)[last];
  for (let i = chain.length - 1; i >= 1; i--) {
    const node = chain[i]!;
    if (Array.isArray(node) || typeof path[i - 1] === "number" || Object.keys(node).length > 0) break;
    delete (chain[i - 1] as Record<string | number, unknown>)[path[i - 1]!];
  }
}

function applyToData(data: Data, ops: Operation[]): Data {
  const next = cloneDeep(data);
  for (const op of ops) {
    if (op.remove) removeIn(next, op.path);
    else setIn(next, op.path, cloneDeep(op.value));
  }
  return next;
}

function applyToYaml(doc: Document, ops: Operation[]) {
  for (const op of ops) {
    if (op.remove) {
      doc.deleteIn(op.path);
      // Objets parents devenus vides : on les retire aussi (sans jamais toucher à un élément de liste).
      for (let i = op.path.length - 1; i >= 1; i--) {
        const ancestor = op.path.slice(0, i);
        if (typeof ancestor[ancestor.length - 1] === "number") break;
        const node = doc.getIn(ancestor, true);
        if (isMap(node) && node.items.length === 0) doc.deleteIn(ancestor);
        else break;
      }
      continue;
    }
    const existing = doc.getIn(op.path, true);
    const isComposite = typeof op.value === "object" && op.value !== null;
    if (isScalar(existing) && !isComposite) {
      // On garde le style du scalaire (guillemets, bloc |…) en changeant seulement sa valeur.
      existing.value = op.value;
    } else {
      doc.setIn(op.path, doc.createNode(op.value));
    }
  }
}

/**
 * Édition « chirurgicale » d'un texte YAML : si toutes les opérations remplacent
 * des scalaires sur une ligne, on remplace seulement ces morceaux de texte.
 * Commentaires, espaces et alignements restent strictement identiques.
 * Renvoie null si une opération demande de restructurer le document.
 */
function surgicalYaml(source: string, doc: Document, ops: Operation[]): string | null {
  const edits: Array<{ start: number; end: number; text: string }> = [];
  for (const op of ops) {
    if (op.remove) {
      const range = yamlRemovalRange(source, doc, op.path);
      if (!range) return null;
      edits.push({ ...range, text: "" });
      continue;
    }
    const node = doc.getIn(op.path, true);
    const value = op.value;
    if (!isScalar(node) || !node.range || (typeof value === "object" && value !== null)) return null;
    if (node.type !== "PLAIN" && node.type !== "QUOTE_DOUBLE" && node.type !== "QUOTE_SINGLE") return null;
    const scalar = new Scalar(value);
    scalar.type = node.type;
    const text = new YamlDocument(scalar).toString({ lineWidth: 0 }).replace(/\n$/, "");
    if (text.includes("\n")) return null;
    edits.push({ start: node.range[0], end: node.range[1], text });
  }
  edits.sort((a, b) => b.start - a.start);
  // Zones qui se chevauchent (ex. objet retiré + champ modifié dedans) : on laisse le cas général trancher.
  for (let i = 1; i < edits.length; i++) if (edits[i]!.end > edits[i - 1]!.start) return null;
  let out = source;
  for (const edit of edits) out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
  return out;
}

/**
 * Lignes à retirer pour supprimer la clé `path` d'un YAML en style bloc, ainsi que les objets
 * parents qui deviendraient vides. Null si la structure demande de réécrire le document.
 */
function yamlRemovalRange(source: string, doc: Document, path: Path): { start: number; end: number } | null {
  let target = path;
  // Objet parent réduit à cette seule clé : on retire le parent (sauf élément de liste).
  while (target.length > 1 && typeof target[target.length - 2] !== "number") {
    const parent = doc.getIn(target.slice(0, -1), true);
    if (isMap(parent) && parent.items.length === 1) target = target.slice(0, -1);
    else break;
  }
  const parent = target.length > 1 ? doc.getIn(target.slice(0, -1), true) : doc.contents;
  if (!isMap(parent) || parent.flow) return null;
  const key = target[target.length - 1];
  const pair = parent.items.find((item) => isScalar(item.key) && item.key.value === key);
  const keyRange = (pair?.key as { range?: [number, number, number] } | undefined)?.range;
  const valueRange = (pair?.value as { range?: [number, number, number] } | null | undefined)?.range;
  if (!pair || !keyRange) return null;
  const lineStart = source.lastIndexOf("\n", keyRange[0] - 1) + 1;
  if (source.slice(lineStart, keyRange[0]).trim() !== "") return null;
  const valueEnd = valueRange ? Math.max(valueRange[1], keyRange[1]) : keyRange[1];
  const newline = source.indexOf("\n", Math.max(valueEnd - 1, keyRange[1]));
  if (newline === -1) {
    // Dernière ligne sans retour final (frontmatter) : on retire aussi le retour qui la précède.
    const before = lineStart > 1 && source[lineStart - 2] === "\r" ? lineStart - 2 : Math.max(0, lineStart - 1);
    return { start: before, end: source.length };
  }
  return { start: lineStart, end: newline + 1 };
}

function withEol(text: string, style: TextStyle): string {
  let out = text.replace(/\r?\n/g, "\n");
  if (style.finalNewline && !out.endsWith("\n")) out += "\n";
  if (!style.finalNewline) out = out.replace(/\n+$/, "");
  return style.eol === "\r\n" ? out.replace(/\n/g, "\r\n") : out;
}

function stringifyJson(data: Data, indent: string, asciiOnly: boolean): string {
  const json = JSON.stringify(data, null, indent);
  return asciiOnly ? json.replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`) : json;
}

function stringifyYaml(doc: Document, indent: number): string {
  return doc.toString({ indent, lineWidth: 0, minContentWidth: 0 });
}

/**
 * Applique les opérations et renvoie le nouveau texte du fichier.
 * Sans opération, le texte d'origine est renvoyé à l'identique.
 */
export function serializeContent(parsed: ParsedDocument, ops: Operation[], original: string): string {
  if (ops.length === 0) return original;

  if (parsed.format === "json") {
    const data = applyToData(parsed.data, ops);
    return withEol(stringifyJson(data, parsed.style.indent, parsed.style.asciiOnly), parsed.style);
  }

  if (parsed.format === "yaml") {
    const surgical = surgicalYaml(original, parsed.doc, ops);
    if (surgical !== null) return surgical;
    const doc = parsed.doc.clone();
    applyToYaml(doc, ops);
    return withEol(stringifyYaml(doc, parsed.style.indent), parsed.style);
  }

  // Markdown : le corps et le frontmatter sont traités séparément.
  const bodyOps = ops.filter((op) => op.path.length === 1 && op.path[0] === MARKDOWN_BODY);
  const fmOps = ops.filter((op) => !(op.path.length >= 1 && op.path[0] === MARKDOWN_BODY));
  const body = bodyOps.length ? String(bodyOps[bodyOps.length - 1]!.value ?? "") : parsed.body;

  let frontmatter = parsed.frontmatter;
  if (fmOps.length) {
    const surgical = parsed.doc && parsed.frontmatter !== null ? surgicalYaml(parsed.frontmatter, parsed.doc, fmOps) : null;
    if (surgical !== null) {
      frontmatter = surgical;
    } else {
      const doc = parsed.doc ? parsed.doc.clone() : parseYaml("{}");
      applyToYaml(doc, fmOps);
      frontmatter = stringifyYaml(doc, parsed.style.indent).replace(/\n$/, "");
    }
  }

  const eol = parsed.style.eol;
  const head = frontmatter !== null ? `---${eol}${frontmatter.replace(/\r?\n/g, eol)}${eol}---${eol}` : "";
  const normalizedBody = eol === "\r\n" ? body.replace(/\r?\n/g, "\r\n") : body.replace(/\r\n/g, "\n");
  return head + normalizedBody;
}

/** Données plates d'un document (pour la lecture et l'historique). */
export function readData(bytes: Uint8Array, format: ContentFormat): Data {
  return parseContent(decodeText(bytes), format).data;
}
