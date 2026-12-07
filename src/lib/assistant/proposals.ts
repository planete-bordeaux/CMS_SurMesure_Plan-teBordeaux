import type { Field } from "@/lib/config/schema";
import type { Path } from "@/lib/content/document";
import { validateValues } from "@/lib/content/validate";
import { projectField } from "@/lib/content/values";
import { describePath } from "@/features/editor/visual/paths";

/**
 * Assistant Claude du CMS : ce qu'il voit du document (résumé du schéma) et ce qu'il peut proposer. Une proposition
 * n'est jamais écrite directement : elle est vérifiée ici (champ existant, modifiable, valeur valide), puis la personne
 * l'applique au formulaire et enregistre elle-même.
 *
 * Trois opérations, appliquées dans l'ordre (chaque chemin désigne le document APRÈS les opérations précédentes) :
 * - « modifier » un champ (texte, image, objet…) ; jamais une liste d'objets entière, pour garder les clés inconnues
 *   de ses éléments (écriture chirurgicale) ;
 * - « ajouter » un élément à une liste, à une position (chemin « liste.INDEX ») ;
 * - « supprimer » un élément de liste (chemin « liste.INDEX ») ;
 * - « deplacer » un élément de liste (chemin « liste.INDEX ») vers « liste.POSITION » (champ `vers`) : même liste, ou
 *   liste dont les éléments ont la même forme ; POSITION est comptée après le retrait (position finale).
 * Sans dépendance à Next ni au réseau : utilisé par le serveur (vérification) et par l'éditeur (application).
 */

export type AssistantAction = "modifier" | "ajouter" | "supprimer" | "deplacer";
export type RawOperation = { action: string; chemin: string; valeur_json?: string; vers?: string };
export type Operation = { action: AssistantAction; path: Path; value?: unknown; to?: Path; label: string };
export type RejectedOperation = { path: string; reason: string };

const ACTIONS = new Set<AssistantAction>(["modifier", "ajouter", "supprimer", "deplacer"]);

/** Forme d'un champ (noms et types) : deux listes de même forme peuvent échanger leurs éléments. */
function shapeOf(field: Field): string {
  if (field.type === "object") return `{${field.fields.map((f) => `${f.name}:${shapeOf(f)}`).join(",")}}`;
  if (field.type === "list") return `[${shapeOf(field.item)}]`;
  return field.type;
}

const isPrefix = (a: Path, b: Path) => a.length <= b.length && a.every((s, k) => s === b[k]);

/** « textes.2.texte » → ["textes", 2, "texte"] ; null si le chemin est mal formé. */
export function parseDotted(dotted: string): Path | null {
  if (typeof dotted !== "string" || !dotted.trim() || dotted.length > 300) return null;
  const parts = dotted.trim().split(".");
  if (parts.some((part) => !part || part.startsWith("__") || part === "constructor" || part === "prototype")) return null;
  return parts.map((part) => (/^\d+$/.test(part) ? Number(part) : part));
}

const labelOfField = (field: Field) => field.label ?? field.name;

/** Libellé lisible d'un chemin : « Textes › 3 › Texte ». */
export function pathLabel(fields: Field[], path: Path): string {
  const labels: string[] = [];
  for (let k = 1; k <= path.length; k++) {
    const segment = path[k - 1];
    if (typeof segment === "number") {
      labels.push(String(segment + 1));
      continue;
    }
    const described = describePath(fields, path.slice(0, k));
    labels.push(described ? labelOfField(described.field) : String(segment));
  }
  return labels.join(" › ");
}

/** Un champ (ou l'un de ses parents) est-il en lecture seule ou caché ? */
function locked(fields: Field[], path: Path): boolean {
  for (let k = 1; k <= path.length; k++) {
    if (typeof path[k - 1] === "number") continue;
    const field = describePath(fields, path.slice(0, k))?.field;
    if (!field || field.readonly || field.hidden) return true;
  }
  return false;
}

export function getAt(target: unknown, path: Path): unknown {
  let node = target;
  for (const segment of path) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Record<string | number, unknown>)[segment as string | number];
  }
  return node;
}

function setAt(target: unknown, path: Path, value: unknown): unknown {
  if (path.length === 0) return value;
  const [head, ...rest] = path;
  const base: Record<string | number, unknown> = Array.isArray(target)
    ? ([...target] as unknown as Record<number, unknown>)
    : target && typeof target === "object"
      ? { ...(target as Record<string, unknown>) }
      : typeof head === "number"
        ? ([] as unknown as Record<number, unknown>)
        : {};
  base[head as string | number] = setAt(base[head as string | number], rest, value);
  return base;
}

/**
 * Applique des opérations (déjà vérifiées) à une copie des valeurs. Les éléments de liste existants sont conservés
 * tels quels (avec leurs clés internes), seuls les éléments ajoutés sont nouveaux. Renvoie les nouvelles valeurs et
 * les chemins à réécrire dans le formulaire (listes modifiées et champs touchés), du plus court au plus long.
 */
export function applyOperations(values: unknown, operations: Array<Pick<Operation, "action" | "path" | "value" | "to">>) {
  let next = values;
  const touched = new Map<string, Path>();
  for (const op of operations) {
    if (op.action === "modifier") {
      next = setAt(next, op.path, structuredClone(op.value));
      touched.set(op.path.join("."), op.path);
      continue;
    }
    const listPath = op.path.slice(0, -1);
    const index = op.path[op.path.length - 1] as number;
    const current = getAt(next, listPath);
    const list = Array.isArray(current) ? [...current] : [];
    if (op.action === "deplacer" && op.to) {
      // L'élément garde ses clés internes (il est déplacé, pas recréé).
      const [moved] = list.splice(index, 1);
      next = setAt(next, listPath, list);
      const targetPath = op.to.slice(0, -1);
      const targetCurrent = getAt(next, targetPath);
      const target = Array.isArray(targetCurrent) ? [...targetCurrent] : [];
      target.splice(Math.min(op.to[op.to.length - 1] as number, target.length), 0, moved);
      next = setAt(next, targetPath, target);
      touched.set(listPath.join("."), listPath);
      touched.set(targetPath.join("."), targetPath);
      continue;
    }
    if (op.action === "ajouter") list.splice(Math.min(index, list.length), 0, structuredClone(op.value));
    else list.splice(index, 1);
    next = setAt(next, listPath, list);
    touched.set(listPath.join("."), listPath);
  }
  // Un champ dans une liste réécrite ensuite est déjà couvert par la liste : on ne garde que les chemins les plus hauts.
  const paths = [...touched.values()].sort((a, b) => a.length - b.length);
  const kept = paths.filter((path, i) => !paths.slice(0, i).some((parent) => parent.length < path.length && parent.every((s, k) => s === path[k])));
  return { values: next, paths: kept };
}

/** Clés d'erreur de validation (« textes.2.texte ») qui concernent un chemin. */
const concerns = (errorPath: string, changePath: string) => errorPath === changePath || errorPath.startsWith(`${changePath}.`) || changePath.startsWith(`${errorPath}.`);

/**
 * Vérifie les opérations proposées par Claude sur les valeurs EN COURS du document : action connue, chemin du
 * schéma, champ modifiable, valeur JSON valide pour son type. Une opération invalide est écartée (avec la raison),
 * les autres sont conservées, dans l'ordre.
 */
export function checkOperations(fields: Field[], values: unknown, raw: RawOperation[], max = 40) {
  const accepted: Operation[] = [];
  const rejected: RejectedOperation[] = [];
  let current: unknown = structuredClone(values ?? {});
  for (const item of raw.slice(0, max)) {
    const where = String(item?.chemin ?? "");
    const action = item?.action as AssistantAction;
    const path = parseDotted(where);
    if (!ACTIONS.has(action)) {
      rejected.push({ path: where, reason: "Action inconnue." });
      continue;
    }
    if (!path || !describePath(fields, path)) {
      rejected.push({ path: where, reason: "Ce champ n'existe pas dans ce document." });
      continue;
    }
    if (locked(fields, path)) {
      rejected.push({ path: where, reason: "Ce champ n'est pas modifiable." });
      continue;
    }
    const field = describePath(fields, path)!.field;
    let value: unknown;
    if (action !== "supprimer" && action !== "deplacer") {
      try {
        value = JSON.parse(item.valeur_json ?? "");
      } catch {
        rejected.push({ path: where, reason: "Valeur illisible." });
        continue;
      }
    }
    if (action === "modifier" && field.type === "list" && field.item.type === "object") {
      rejected.push({ path: where, reason: "Une liste se modifie élément par élément (ajouter, supprimer, ou modifier un champ d'un élément)." });
      continue;
    }
    if (action !== "modifier") {
      const index = path[path.length - 1];
      const list = getAt(current, path.slice(0, -1));
      const parent = describePath(fields, path.slice(0, -1))?.field;
      if (typeof index !== "number" || parent?.type !== "list") {
        rejected.push({ path: where, reason: "Pour ajouter ou supprimer, indiquez « liste.POSITION »." });
        continue;
      }
      const length = Array.isArray(list) ? list.length : 0;
      if (action === "ajouter" ? index > length : index >= length) {
        rejected.push({ path: where, reason: "Cette position n'existe pas dans la liste." });
        continue;
      }
    }
    let to: Path | undefined;
    if (action === "deplacer") {
      const target = parseDotted(String(item?.vers ?? ""));
      const targetList = target ? describePath(fields, target.slice(0, -1))?.field : undefined;
      const sourceList = describePath(fields, path.slice(0, -1))!.field;
      const position = target?.[target.length - 1];
      if (!target || typeof position !== "number" || targetList?.type !== "list" || sourceList.type !== "list" || locked(fields, target.slice(0, -1))) {
        rejected.push({ path: where, reason: "Pour déplacer, indiquez l'arrivée « liste.POSITION » (champ vers)." });
        continue;
      }
      if (shapeOf(targetList.item) !== shapeOf(sourceList.item)) {
        rejected.push({ path: where, reason: "Cet élément ne peut aller que dans une liste du même type." });
        continue;
      }
      const sourcePath = path.slice(0, -1);
      const targetPath = target.slice(0, -1);
      const same = sourcePath.join(".") === targetPath.join(".");
      // Pas de dépôt dans l'élément lui-même, ni dans une liste qui le contient (ses chemins bougeraient).
      if (!same && (isPrefix(path, targetPath) || isPrefix(targetPath, sourcePath))) {
        rejected.push({ path: where, reason: "Impossible de déplacer un élément dans lui-même." });
        continue;
      }
      const targetItems = getAt(current, targetPath);
      const finalLength = (Array.isArray(targetItems) ? targetItems.length : 0) - (same ? 1 : 0);
      if (position > finalLength) {
        rejected.push({ path: where, reason: "Cette position d'arrivée n'existe pas dans la liste." });
        continue;
      }
      if (same && position === path[path.length - 1]) {
        rejected.push({ path: where, reason: "L'élément est déjà à cette position." });
        continue;
      }
      to = target;
    }
    // Nouvel élément : complété avec les valeurs par défaut du schéma, comme un élément ajouté depuis le formulaire.
    if (action === "ajouter") {
      const list = describePath(fields, path.slice(0, -1))!.field;
      if (list.type === "list") value = projectField(value, list.item);
    }
    const op = { action, path, ...(action === "supprimer" || action === "deplacer" ? {} : { value }), ...(to ? { to } : {}) };
    const candidate = applyOperations(current, [op]).values;
    const result = validateValues(candidate, fields);
    const keys = [(action === "modifier" ? path : path.slice(0, -1)).join("."), ...(to ? [to.slice(0, -1).join(".")] : [])];
    const own = result.ok ? [] : Object.entries(result.errors).filter(([errorPath]) => keys.some((key) => concerns(errorPath, key)));
    if (own.length) {
      rejected.push({ path: where, reason: own[0]![1] });
      continue;
    }
    current = candidate;
    accepted.push({ ...op, label: to ? `${pathLabel(fields, path)} → ${pathLabel(fields, to)}` : pathLabel(fields, path) });
  }
  if (raw.length > max) rejected.push({ path: "…", reason: `Au plus ${max} opérations par proposition.` });
  return { accepted, rejected };
}

/** Résumé compact du schéma pour Claude : un champ par ligne, avec son chemin, son type et ses contraintes. */
export function schemaSummary(fields: Field[], prefix = "", depth = 0, out: string[] = []): string[] {
  for (const field of fields) {
    if (field.hidden) continue;
    if (out.length > 600) break;
    const path = prefix ? `${prefix}.${field.name}` : field.name;
    const when = field.when;
    const flags = [
      field.readonly ? "lecture seule" : "",
      field.required ? "obligatoire" : "",
      field.type === "number" && field.min !== undefined ? `min ${field.min}` : "",
      field.max !== undefined ? `max ${field.max}` : "",
      field.type === "number" && field.unit ? `en ${field.unit}` : "",
      when ? `seulement si ${Object.entries(when).map(([k, v]) => `${k} ∈ [${(Array.isArray(v) ? v : [v]).join(", ")}]`).join(" et ")}` : "",
    ].filter(Boolean);
    let type: string = field.type;
    if (field.type === "select") type = `select (${field.options.map((o) => (typeof o === "object" ? (o.label && o.label !== String(o.value) ? `${o.value} = ${o.label}` : o.value) : o)).join(" | ")})`;
    if (field.type === "list") type = field.item.type === "object" ? "liste d'objets" : `liste de ${field.item.type}`;
    out.push(`${"  ".repeat(depth)}- ${path} : ${type} — « ${labelOfField(field)} »${flags.length ? ` (${flags.join(", ")})` : ""}`);
    if (field.type === "object") schemaSummary(field.fields, path, depth + 1, out);
    if (field.type === "list" && field.item.type === "object") schemaSummary(field.item.fields, `${path}.N`, depth + 1, out);
  }
  return out;
}
