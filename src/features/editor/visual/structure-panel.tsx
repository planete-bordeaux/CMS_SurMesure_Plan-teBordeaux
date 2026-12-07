"use client";

import * as React from "react";
import { ArrowDown, ArrowUp, GripVertical, ListTree, Trash2 } from "lucide-react";
import type { ListInfo, TreeItem } from "@/lib/preview/protocol";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";

const listOf = (item: string) => item.slice(0, item.lastIndexOf("."));
const indexOf = (item: string) => Number(item.slice(item.lastIndexOf(".") + 1));

/**
 * Panneau « Structure » de l'aperçu : les blocs de la page (sections, cartes, boutons…) en arbre, comme le
 * navigateur de Webflow. Un clic sélectionne le bloc dans la page ; glisser une ligne (ou les flèches) le déplace ;
 * la corbeille le supprime. Mêmes opérations que la barre d'outils de la page (annulables).
 */
export function StructurePanel({
  tree,
  lists,
  labelOf,
  selected,
  readOnly,
  onSelect,
  onMove,
  onRemove,
}: {
  tree: TreeItem[];
  lists: Record<string, ListInfo>;
  labelOf: (item: TreeItem) => string;
  selected: string | null;
  readOnly: boolean;
  onSelect: (item: string) => void;
  /** Déplacer `item` dans `list` à la position `index` (comptée avant le retrait, comme la page). */
  onMove: (item: string, list: string, index: number) => void;
  onRemove: (item: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [dragging, setDragging] = React.useState<string | null>(null);
  const [over, setOver] = React.useState<{ item: string; after: boolean } | null>(null);

  // Lignes visibles : un bloc dont un ancêtre n'est pas dans l'arbre est rattaché au niveau de la page.
  const siblings = React.useMemo(() => {
    const byList = new Map<string, TreeItem[]>();
    for (const node of tree) {
      const key = listOf(node.item);
      byList.set(key, [...(byList.get(key) ?? []), node]);
    }
    return byList;
  }, [tree]);

  const canDrop = (target: TreeItem) => {
    if (!dragging || dragging === target.item || readOnly) return false;
    const from = lists[listOf(dragging)];
    const to = lists[listOf(target.item)];
    // Pas de dépôt d'un bloc dans lui-même.
    return Boolean(from && to && from.shape === to.shape && !target.item.startsWith(`${dragging}.`));
  };

  const drop = (target: TreeItem, after: boolean) => {
    if (!dragging || !canDrop(target)) return;
    onMove(dragging, listOf(target.item), indexOf(target.item) + (after ? 1 : 0));
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="xs" variant="ghost" className="text-muted" aria-label={t("visual.structure.title")} disabled={tree.length === 0}>
          <ListTree /> <span className="max-sm:sr-only">{t("visual.structure.button")}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0" data-structure-panel>
        <div className="border-b border-border px-3 py-2.5">
          <p className="text-sm font-semibold">{t("visual.structure.title")}</p>
          <p className="text-xs text-muted">{readOnly ? t("visual.structure.readOnly") : t("visual.structure.hint")}</p>
        </div>
        <ul className="max-h-[60dvh] overflow-y-auto p-1.5 scrollbar-thin" role="tree" aria-label={t("visual.structure.title")}>
          {tree.map((node) => {
            const info = lists[listOf(node.item)];
            const group = siblings.get(listOf(node.item)) ?? [];
            const position = group.findIndex((n) => n.item === node.item);
            const previous = group[position - 1];
            const next = group[position + 1];
            const movable = Boolean(info && !readOnly);
            const label = labelOf(node);
            const isOver = over?.item === node.item && canDrop(node);
            return (
              <li
                key={node.item}
                role="treeitem"
                aria-level={node.depth + 1}
                aria-selected={selected === node.item}
                draggable={movable}
                onDragStart={(event) => {
                  setDragging(node.item);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", node.item);
                }}
                onDragEnd={() => {
                  setDragging(null);
                  setOver(null);
                }}
                onDragOver={(event) => {
                  if (!canDrop(node)) return;
                  event.preventDefault();
                  const rect = event.currentTarget.getBoundingClientRect();
                  setOver({ item: node.item, after: event.clientY > rect.top + rect.height / 2 });
                }}
                onDragLeave={() => setOver((current) => (current?.item === node.item ? null : current))}
                onDrop={(event) => {
                  event.preventDefault();
                  drop(node, over?.after ?? false);
                  setDragging(null);
                  setOver(null);
                }}
                className={cn(
                  "group relative flex items-center gap-1 rounded-md py-0.5 pr-1 text-sm",
                  selected === node.item ? "bg-accent-soft text-accent-text" : "hover:bg-surface-2",
                  dragging === node.item && "opacity-50",
                )}
                style={{ paddingLeft: 4 + Math.min(node.depth, 6) * 14 }}
              >
                {isOver && <span className={cn("absolute inset-x-1 h-0.5 rounded bg-accent", over?.after ? "-bottom-px" : "-top-px")} aria-hidden />}
                <GripVertical className={cn("size-3.5 shrink-0 text-subtle", movable ? "cursor-grab" : "opacity-0")} aria-hidden />
                <button type="button" className="min-w-0 flex-1 truncate rounded px-1 py-1 text-left focus-ring" data-focus-ring onClick={() => onSelect(node.item)}>
                  {label}
                </button>
                {movable && (
                  <span className="flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={t("visual.structure.up", { label })}
                      disabled={!previous}
                      onClick={() => previous && onMove(node.item, listOf(node.item), indexOf(previous.item))}
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={t("visual.structure.down", { label })}
                      disabled={!next}
                      onClick={() => next && onMove(node.item, listOf(node.item), indexOf(next.item) + 1)}
                    >
                      <ArrowDown />
                    </Button>
                    {info?.remove && (
                      <Button size="icon-xs" variant="destructive-ghost" aria-label={t("visual.structure.remove", { label })} onClick={() => onRemove(node.item)}>
                        <Trash2 />
                      </Button>
                    )}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
