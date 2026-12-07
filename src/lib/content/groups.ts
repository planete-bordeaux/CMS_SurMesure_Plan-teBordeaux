/**
 * Regroupement des contenus d'un site dans la navigation : `group: "Guide"` (un niveau) ou
 * `group: "Français / Guide"` (deux niveaux). Les contenus sans groupe restent en tête, à plat.
 */

export type Grouped<T> = {
  /** Contenus sans groupe, dans l'ordre de la config. */
  loose: T[];
  /** Groupes dans l'ordre de première apparition. */
  groups: Array<{ title: string; entries: T[]; children: Array<{ title: string; entries: T[] }>; count: number }>;
};

const SEPARATOR = /\s*\/\s*/;

export function groupEntries<T extends { group?: string }>(items: T[]): Grouped<T> {
  const loose: T[] = [];
  type Node = { title: string; entries: T[]; children: Map<string, { title: string; entries: T[] }> };
  const groups = new Map<string, Node>();
  for (const item of items) {
    const parts = (item.group ?? "").split(SEPARATOR).filter(Boolean);
    if (parts.length === 0) {
      loose.push(item);
      continue;
    }
    const [top, sub] = parts as [string, string?];
    const group: Node = groups.get(top) ?? { title: top, entries: [], children: new Map() };
    groups.set(top, group);
    if (!sub) group.entries.push(item);
    else {
      const child = group.children.get(sub) ?? { title: sub, entries: [] };
      group.children.set(sub, child);
      child.entries.push(item);
    }
  }
  return {
    loose,
    groups: [...groups.values()].map((g) => ({
      title: g.title,
      entries: g.entries,
      children: [...g.children.values()],
      count: g.entries.length + [...g.children.values()].reduce((n, c) => n + c.entries.length, 0),
    })),
  };
}

/** Comparaison insensible à la casse et aux accents (filtre de la navigation). */
export const foldText = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
