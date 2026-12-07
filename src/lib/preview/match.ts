import type { Field } from "@/lib/config/schema";
import type { Path } from "@/lib/content/document";
import type { Binding, OutlineNode } from "./protocol";
import { markdownToHtml } from "./markdown";

/**
 * Relie les champs d'un document aux éléments de la page du site, sans rien
 * demander au site. Trois passes, de la plus sûre à la plus déduite :
 *
 * 1. Repères explicites (data-triaina="…") si le site en pose.
 * 2. Correspondance des valeurs : le texte (ou l'image) du champ est retrouvé tel
 *    quel dans la page. Pour les listes, l'ordre des éléments suit l'ordre de la page :
 *    les valeurs uniques servent d'ancres, les valeurs répétées (« Réserver »…) sont
 *    placées entre deux ancres.
 * 3. Interpolation : un champ vide (le site affiche un faux texte) est placé sur le
 *    bloc de texte situé entre ses deux voisins, si le nombre de blocs correspond exactement.
 */

export type TargetKind = "html" | "text" | "image";

export type Target = {
  path: Path;
  kind: TargetKind;
  /** Texte riche en Markdown (converti en HTML pour l'aperçu). */
  markdown?: boolean;
  /** Suite ordonnée (liste) du champ, ou null pour un champ isolé. */
  seq: string | null;
  order: number;
  /** Clé de comparaison (vide si le champ est vide ou sans texte, ex. une image seule). */
  key: string;
  /** Champ vide : le site affiche sans doute un texte provisoire à sa place. */
  blank: boolean;
  /** Texte alternatif associé à une image (même élément de liste). */
  altPath?: Path;
};

export type MatchResult = {
  bindings: Binding[];
  /** Chemins (joints par « . ») des champs placés dans la page. */
  matched: Set<string>;
  unmatched: Path[];
};

const ENTITIES: Record<string, string> = {
  nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“",
  laquo: "«", raquo: "»", hellip: "…", ndash: "–", mdash: "—", euro: "€", copy: "©", reg: "®", trade: "™",
  deg: "°", times: "×", middot: "·", bull: "•", eacute: "é", egrave: "è", ecirc: "ê", agrave: "à", acirc: "â",
  ccedil: "ç", ocirc: "ô", ucirc: "û", ugrave: "ù", icirc: "î", iuml: "ï", euml: "ë", oelig: "œ", Eacute: "É",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
    if (code[0] === "#") {
      const n = code[1]?.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : entity;
    }
    return ENTITIES[code] ?? entity;
  });
}

/** Texte sans aucun espace, comme le calcule le script d'aperçu (textContent). */
export function textKey(value: string, html: boolean): string {
  const text = html ? decodeEntities(value.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]*>/g, "")) : value;
  return text.replace(/\s+/g, "").normalize("NFC");
}

/** Clé d'une image : chemin public, sans origine, préfixe d'aperçu, requête ni ancre. */
export function imageKey(value: unknown, prefix = ""): string {
  if (typeof value !== "string" || !value.trim()) return "";
  let url = value.trim().split(/[?#]/)[0]!;
  if (/^https?:\/\//i.test(url)) {
    try {
      url = new URL(url).pathname;
    } catch {
      return "";
    }
  }
  if (prefix && url.startsWith(`${prefix}/`)) url = url.slice(prefix.length);
  try {
    url = decodeURI(url);
  } catch {
    // URL mal encodée : on la garde telle quelle.
  }
  return `img:${url}`;
}

const TABLE_TAGS = new Set(["td", "th", "caption"]);
const PROSE_TAGS = new Set(["p", "li", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "dd", "dt", "figcaption"]);

const ALT_NAME = /(^|_)alt($|_)|alternati/i;

/** Liste les champs modifiables qui peuvent apparaître dans la page. */
export function collectTargets(fields: Field[], values: unknown): Target[] {
  const out: Target[] = [];
  const counters = new Map<string, number>();
  const next = (seq: string | null) => {
    if (!seq) return 0;
    const n = counters.get(seq) ?? 0;
    counters.set(seq, n + 1);
    return n;
  };
  const read = (value: unknown, name: string) => (value && typeof value === "object" ? (value as Record<string, unknown>)[name] : undefined);

  const visitAll = (list: Field[], value: unknown, base: Path, seq: string | null) => {
    // Texte alternatif : un champ « alt » voisin d'une image suit l'image (attribut alt).
    const image = list.find((f) => f.type === "image" && !f.hidden);
    const alt = image ? list.find((f) => f !== image && (f.type === "string" || f.type === "text") && ALT_NAME.test(f.name)) : undefined;
    for (const field of list) {
      if (field === alt) continue;
      visit(field, read(value, field.name), [...base, field.name], seq, field === image && alt ? [...base, alt.name] : undefined);
    }
  };

  const visit = (field: Field, value: unknown, path: Path, seq: string | null, altPath?: Path) => {
    if (field.hidden || field.readonly) return;
    switch (field.type) {
      case "string":
      case "text":
        const text = typeof value === "string" ? value : "";
        out.push({ path, kind: "text", seq, order: next(seq), key: textKey(text, false), blank: !text.trim() });
        return;
      case "richtext": {
        const markdown = field.format === "markdown";
        const raw = typeof value === "string" ? value : "";
        out.push({ path, kind: "html", markdown, seq, order: next(seq), key: textKey(markdown ? markdownToHtml(raw) : raw, true), blank: !raw.trim() });
        return;
      }
      case "image":
        out.push({ path, kind: "image", seq, order: next(seq), key: imageKey(value), blank: !imageKey(value), altPath });
        return;
      case "object":
        visitAll(field.fields, value, path, seq);
        return;
      case "list": {
        const items = Array.isArray(value) ? value : [];
        const listSeq = path.join(".");
        items.forEach((item, index) => {
          if (field.item.type === "object") visitAll(field.item.fields, item, [...path, index], listSeq);
          else visit(field.item, item, [...path, index], listSeq);
        });
        return;
      }
      default:
        return;
    }
  };

  visitAll(fields, values, [], null);
  return out;
}

/** « textes[id=intro.titre].texte@alt » → chemin dans les valeurs + attribut éventuel. */
export function parseMarker(marker: string, values: unknown): Array<{ path: Path; attr?: string }> {
  const specs: Array<{ path: Path; attr?: string }> = [];
  for (const token of marker.trim().split(/\s+/)) {
    if (!token) continue;
    const at = token.lastIndexOf("@");
    const attr = at > 0 ? token.slice(at + 1) : undefined;
    const expr = at > 0 ? token.slice(0, at) : token;
    const path: Path = [];
    let node: unknown = values;
    let ok = true;
    const re = /([^.[\]]+)|\[([^\]]*)\]/g;
    for (const m of expr.matchAll(re)) {
      if (m[1] !== undefined) {
        const part = /^\d+$/.test(m[1]) && Array.isArray(node) ? Number(m[1]) : m[1];
        path.push(part);
        node = node && typeof node === "object" ? (node as Record<string | number, unknown>)[part] : undefined;
      } else {
        const inside = m[2] ?? "";
        const eq = inside.indexOf("=");
        let index = -1;
        if (/^\d+$/.test(inside)) index = Number(inside);
        else if (eq > 0 && Array.isArray(node)) {
          const [k, v] = [inside.slice(0, eq), inside.slice(eq + 1)];
          index = node.findIndex((item) => item && typeof item === "object" && String((item as Record<string, unknown>)[k]) === v);
        }
        if (index < 0 || !Array.isArray(node)) {
          ok = false;
          break;
        }
        path.push(index);
        node = node[index];
      }
    }
    if (ok && path.length) specs.push({ path, attr: attr && /^[a-z][\w-]*$/i.test(attr) ? attr.toLowerCase() : undefined });
  }
  return specs;
}

/** Plus longue sous-suite strictement croissante (ordre des éléments dans la page). */
function longestIncreasing<T>(items: T[], value: (item: T) => number): T[] {
  const tails: number[] = [];
  const prev = new Array<number>(items.length).fill(-1);
  for (let k = 0; k < items.length; k++) {
    const v = value(items[k]!);
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (value(items[tails[mid]!]!) < v) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[k] = tails[lo - 1]!;
    tails[lo] = k;
  }
  const result: T[] = [];
  for (let k = tails.length ? tails[tails.length - 1]! : -1; k >= 0; k = prev[k]!) result.unshift(items[k]!);
  return result;
}

export function matchOutline(nodes: OutlineNode[], targets: Target[], options: { prefix?: string; values?: unknown; seasonIds?: string[] } = {}): MatchResult {
  const prefix = options.prefix ?? "";
  const byIndex = new Map(nodes.map((n) => [n.i, n]));
  const contains = (a: OutlineNode, b: OutlineNode) => a.i < b.i && b.i <= a.end;
  const bindings: Binding[] = [];
  const done = new Map<Target, number>();
  const usedText = new Set<number>();
  const usedImage = new Set<number>();
  const isImage = (t: Target) => t.kind === "image";
  const used = (t: Target, n: OutlineNode) => (isImage(t) ? usedImage : usedText).has(n.i);

  const bind = (t: Target, n: OutlineNode, mode?: Binding["mode"], attr?: string) => {
    // Texte indicatif d'un champ de formulaire : c'est l'attribut qui change, pas le contenu.
    if (!mode && !isImage(t) && n.ph && n.ph === t.key && n.key !== t.key) {
      mode = "attr";
      attr = "placeholder";
    }
    bindings.push({ el: n.i, path: t.path, mode: mode ?? (isImage(t) ? "src" : t.kind === "html" ? "html" : "text"), ...(attr ? { attr } : {}) });
    if (isImage(t) && t.altPath && !attr && n.tag === "img") bindings.push({ el: n.i, path: t.altPath, mode: "attr", attr: "alt" });
    (isImage(t) ? usedImage : usedText).add(n.i);
    if (!done.has(t)) done.set(t, n.i);
  };

  // 1. Repères explicites posés par le site.
  const byPath = new Map(targets.map((t) => [t.path.join("."), t]));
  const altOwners = new Map(targets.filter((t) => t.altPath).map((t) => [t.altPath!.join("."), t]));
  for (const node of nodes) {
    if (!node.marker) continue;
    for (const found of parseMarker(node.marker, options.values)) {
      // Repère d'une variante saisonnière (« ete.hero.image ») : le champ est celui du contenu commun.
      const spec = options.seasonIds?.includes(String(found.path[0])) && found.path.length > 1 ? { ...found, path: found.path.slice(1) } : found;
      const key = spec.path.join(".");
      const target = byPath.get(key);
      if (target) {
        const mode = spec.attr === undefined ? undefined : spec.attr === "src" || spec.attr === "poster" ? "src" : "attr";
        bind(target, node, mode, mode === "attr" ? spec.attr : undefined);
      } else if (altOwners.has(key) && spec.attr) {
        bindings.push({ el: node.i, path: spec.path, mode: "attr", attr: spec.attr });
      }
    }
  }

  // 2. Candidats : éléments dont le texte (le plus profond) ou l'image correspond.
  const textGroups = new Map<string, OutlineNode[]>();
  const imageGroups = new Map<string, OutlineNode[]>();
  for (const node of nodes) {
    if (node.key) textGroups.set(node.key, [...(textGroups.get(node.key) ?? []), node]);
    if (node.ph && node.ph !== node.key) textGroups.set(node.ph, [...(textGroups.get(node.ph) ?? []), node]);
    for (const url of node.imgs ?? []) {
      const key = imageKey(url, prefix);
      const group = imageGroups.get(key) ?? [];
      if (key && !group.includes(node)) imageGroups.set(key, [...group, node]);
    }
  }
  for (const [key, group] of textGroups) {
    const sorted = group.sort((a, b) => a.i - b.i);
    textGroups.set(key, sorted.filter((a) => !sorted.some((b) => b !== a && contains(a, b))));
  }
  const candidates = (t: Target) => (t.key ? ((isImage(t) ? imageGroups : textGroups).get(t.key) ?? []).filter((n) => !used(t, n)) : []);

  const keyCounts = new Map<string, number>();
  const countKey = (t: Target) => `${isImage(t) ? "i" : "t"}:${t.key}`;
  for (const t of targets) if (t.key && !done.has(t)) keyCounts.set(countKey(t), (keyCounts.get(countKey(t)) ?? 0) + 1);
  const unique = (t: Target) => keyCounts.get(countKey(t)) === 1;

  // Champs isolés à valeur unique d'abord (ex. titre de l'en-tête).
  for (const t of targets) {
    if (t.seq !== null || done.has(t) || !unique(t)) continue;
    const found = candidates(t);
    if (found.length === 1) bind(t, found[0]!);
  }

  // 3. Suites (listes), séparément pour les textes et les images.
  const sequences = new Map<string, Target[]>();
  for (const t of targets) {
    if (t.seq === null) continue;
    const key = `${t.seq}|${isImage(t) ? "img" : "txt"}`;
    sequences.set(key, [...(sequences.get(key) ?? []), t]);
  }
  for (const list of sequences.values()) {
    list.sort((a, b) => a.order - b.order);

    // a) Ancres : valeur unique dans le document et une seule place possible dans la page.
    const placed = list
      .map((t) => {
        if (done.has(t)) return { t, n: byIndex.get(done.get(t)!)! };
        if (!unique(t)) return null;
        const found = candidates(t);
        return found.length === 1 ? { t, n: found[0]! } : null;
      })
      .filter((x): x is { t: Target; n: OutlineNode } => x !== null);
    for (const { t, n } of longestIncreasing(placed, (x) => x.n.i)) if (!done.has(t)) bind(t, n);

    // b) Valeurs répétées : première occurrence libre entre les deux voisins placés.
    let last = -1;
    list.forEach((t, k) => {
      if (done.has(t)) {
        last = done.get(t)!;
        return;
      }
      let upper = Infinity;
      for (let m = k + 1; m < list.length; m++) {
        const e = done.get(list[m]!);
        if (e !== undefined) {
          upper = e;
          break;
        }
      }
      const found = candidates(t).find((n) => n.i > last && n.i < upper);
      if (found) {
        bind(t, found);
        last = found.i;
      }
    });

    // c) Interpolation des champs restants (textes seulement), par séries entre deux voisins placés.
    //    En début ou en fin de liste, la série est bornée par le bloc parent du voisin (jamais au-delà).
    if (list[0] && isImage(list[0])) continue;
    const free = (n: OutlineNode) => {
      if (!n.block || usedText.has(n.i)) return false;
      for (const i of usedText) {
        const u = byIndex.get(i);
        if (u && (contains(u, n) || contains(n, u))) return false;
      }
      return true;
    };
    // Si le compte ne tombe pas juste, on réessaie sans les cellules de tableau, puis avec les seuls blocs de prose.
    const filters = [(_: OutlineNode) => true, (n: OutlineNode) => !TABLE_TAGS.has(n.tag), (n: OutlineNode) => PROSE_TAGS.has(n.tag)];
    const fill = (run: Target[], after: number, before: number) => {
      const inRange = nodes.filter((n) => n.i > after && n.i < before && free(n));
      for (const keep of filters) {
        const blocks = inRange.filter(keep);
        if (blocks.length === run.length) {
          run.forEach((r, k) => bind(r, blocks[k]!));
          return;
        }
      }
    };
    let previous: OutlineNode | null = null;
    let run: Target[] = [];
    for (const t of list) {
      const e = done.get(t);
      if (e === undefined) {
        // Un contenu sans texte (ex. une image seule dans un paragraphe) n'occupe pas de bloc de texte.
        if (t.blank || t.key) run.push(t);
        continue;
      }
      const node = byIndex.get(e)!;
      if (run.length) {
        if (previous) fill(run, previous.end, node.i);
        else if (node.ps !== undefined) fill(run, node.ps, node.i);
      }
      previous = node;
      run = [];
    }
    if (run.length && previous?.pe !== undefined) fill(run, previous.end, previous.pe + 1);
  }

  // 4. Champs isolés restants : toutes les occurrences (quatre au plus).
  for (const t of targets) {
    if (t.seq !== null || done.has(t)) continue;
    for (const n of candidates(t).slice(0, 4)) bind(t, n);
  }

  const matched = new Set([...done.keys()].map((t) => t.path.join(".")));
  return { bindings, matched, unmatched: targets.filter((t) => !done.has(t)).map((t) => t.path) };
}
