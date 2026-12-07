"use client";

import { shownFields } from "@/lib/config/when";
import * as React from "react";
import { AnimatePresence, motion, Reorder, useDragControls } from "motion/react";
import { ArrowDown, ArrowUp, ChevronDown, GripVertical, MoreHorizontal, Plus, Trash2, X } from "lucide-react";
import type { Field as FieldDef, ListField as ListFieldDef } from "@/lib/config/schema";
import type { Path } from "@/lib/content/document";
import { emptyValue, isPlainObject, KEY, stripInternal } from "@/lib/content/values";
import { fillLabel, fillTemplate, stripTags } from "@/lib/content/text";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { t, tn } from "@/lib/i18n";
import { fieldId, useEditor } from "../editor-context";
import { newKey } from "../form-state";
import { FieldRenderer } from "./field-renderer";
import { ObjectMasking } from "./layer-decor";

// ——— Objets ———

/** Groupe de champs imbriqués (fieldset). Les objets de premier niveau sont des sections (voir DocumentForm). */
export function ObjectField({ field, path, value }: { field: FieldDef; path: Path; value: unknown }) {
  if (field.type !== "object") return null;
  const data = isPlainObject(value) ? value : {};
  return (
    <fieldset data-zone-path={JSON.stringify(path)} className="space-y-4 rounded-lg border border-border bg-surface-2/40 p-4">
      <legend className="-ml-1 px-1 text-sm font-medium">{fillLabel(field.label, data)}</legend>
      {field.description && <p className="-mt-2 text-xs text-muted">{field.description}</p>}
      <ObjectMasking field={field} path={path} />
      {shownFields(field.fields, data).map((child) => (
        <FieldRenderer key={child.name} field={child} path={[...path, child.name]} value={data[child.name]} />
      ))}
    </fieldset>
  );
}

// ——— Listes ———

const TEXT_TYPES = ["string", "text", "richtext", "seo_title", "seo_description"];

/** Libellé d'une valeur de liste de choix (« titre » → « Titre ») ; la valeur elle-même sinon. */
function optionLabel(field: FieldDef, value: unknown): unknown {
  if (field.type !== "select") return value;
  return field.options.find((o) => o.value === value)?.label ?? value;
}

export function itemTitle(list: ListFieldDef, item: unknown, index: number) {
  // Élément simple d'une liste de choix (ex. ordre des sections) : son libellé.
  if (list.item.type === "select" && (typeof item === "string" || typeof item === "number")) return String(optionLabel(list.item, item));
  if (list.summary && isPlainObject(item)) {
    // Les choix s'affichent par leur libellé (« Titre · … », pas « titre · … »).
    const shown = list.item.type === "object" ? Object.fromEntries(Object.entries(item).map(([key, value]) => {
      const child = (list.item as Extract<FieldDef, { type: "object" }>).fields.find((f) => f.name === key);
      return [key, child ? optionLabel(child, value) : value];
    })) : item;
    const text = fillTemplate(list.summary, shown);
    if (text) return text;
  }
  if (isPlainObject(item) && list.item.type === "object") {
    for (const child of list.item.fields) {
      const v = item[child.name];
      if (typeof v === "string" && v.trim() && !child.hidden && TEXT_TYPES.includes(child.type)) {
        return stripTags(v).slice(0, 80);
      }
    }
  }
  return t("fields.item", { index: index + 1 });
}

/**
 * Aperçu du texte modifiable d'un élément replié, affiché sous son titre quand
 * celui-ci vient d'un résumé (ex. « Bloc 1 · Titre ») : on voit ce qu'on va modifier sans déplier.
 */
function itemPreview(list: ListFieldDef, item: unknown): string | null {
  if (!list.summary || list.item.type !== "object" || !isPlainObject(item)) return null;
  const field = list.item.fields.find((f) => !f.hidden && !f.readonly && TEXT_TYPES.includes(f.type));
  if (!field) return null;
  const value = item[field.name];
  return typeof value === "string" ? stripTags(value) : "";
}

function ItemMenu({
  index,
  count,
  onMove,
  onRemove,
  locked,
}: {
  index: number;
  count: number;
  onMove: (from: number, to: number) => void;
  onRemove: () => void;
  locked: boolean;
}) {
  if (locked) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={t("common.moreActions")} className="max-sm:size-9">
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem disabled={index === 0} onSelect={() => onMove(index, index - 1)}>
          <ArrowUp /> {t("common.moveUp")}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={index === count - 1} onSelect={() => onMove(index, index + 1)}>
          <ArrowDown /> {t("common.moveDown")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={onRemove}>
          <Trash2 /> {t("fields.removeItem")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ObjectItem({
  list,
  path,
  item,
  index,
  count,
  itemKey,
  expanded,
  onToggle,
  onMove,
  onRemove,
  locked,
}: {
  list: ListFieldDef;
  path: Path;
  item: unknown;
  index: number;
  count: number;
  itemKey: string;
  expanded: boolean;
  onToggle: () => void;
  onMove: (from: number, to: number) => void;
  onRemove: () => void;
  locked: boolean;
}) {
  const controls = useDragControls();
  const data = isPlainObject(item) ? item : {};
  const bodyId = `${fieldId(path)}-body`;
  const itemFields = list.item.type === "object" ? list.item.fields : [];
  const preview = expanded ? null : itemPreview(list, item);

  return (
    <Reorder.Item
      value={itemKey}
      dragListener={false}
      dragControls={controls}
      data-zone-path={JSON.stringify(path)}
      className="relative list-none rounded-lg border border-border bg-surface shadow-xs"
      whileDrag={{ scale: 1.01, boxShadow: "var(--elevation-lg)", zIndex: 10 }}
      layout="position"
    >
      <div className="flex items-center gap-1 py-1 pr-1.5 pl-1">
        {!locked && (
          <button
            type="button"
            aria-label={`Déplacer l'élément ${index + 1} (Alt + flèches au clavier)`}
            onPointerDown={(e) => controls.start(e)}
            onKeyDown={(e) => {
              if (e.altKey && e.key === "ArrowUp" && index > 0) {
                e.preventDefault();
                onMove(index, index - 1);
              }
              if (e.altKey && e.key === "ArrowDown" && index < count - 1) {
                e.preventDefault();
                onMove(index, index + 1);
              }
            }}
            data-focus-ring
            className="grid size-8 shrink-0 cursor-grab touch-none place-items-center rounded-md text-subtle transition-colors hover:bg-surface-2 hover:text-muted focus-ring active:cursor-grabbing max-sm:size-10"
          >
            <GripVertical className="size-4" />
          </button>
        )}
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          aria-controls={bodyId}
          data-focus-ring
          className="flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-sm focus-ring max-sm:min-h-10"
        >
          <span className="w-5 shrink-0 text-xs text-subtle tabular-nums">{index + 1}</span>
          <span className="min-w-0 py-1">
            <span className="block truncate font-medium">{itemTitle(list, item, index)}</span>
            {preview !== null && (
              <span dir="auto" className={cn("block truncate text-xs", preview ? "text-muted" : "text-subtle italic")}>
                {preview || t("fields.emptyItem")}
              </span>
            )}
          </span>
          <ChevronDown className={cn("ml-auto size-4 shrink-0 text-subtle transition-transform duration-200", expanded && "rotate-180")} />
        </button>
        <ItemMenu index={index} count={count} onMove={onMove} onRemove={onRemove} locked={locked} />
      </div>
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            id={bodyId}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="space-y-4 border-t border-border px-4 pt-4 pb-4 sm:pl-11">
              {shownFields(itemFields, data).map((child) => (
                <FieldRenderer key={child.name} field={child} path={[...path, child.name]} value={data[child.name]} />
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Reorder.Item>
  );
}

function ScalarItem({
  list,
  path,
  item,
  index,
  count,
  itemKey,
  onMove,
  onRemove,
  locked,
}: {
  list: ListFieldDef;
  path: Path;
  item: unknown;
  index: number;
  count: number;
  itemKey: string;
  onMove: (from: number, to: number) => void;
  onRemove: () => void;
  locked: boolean;
}) {
  const controls = useDragControls();
  const { onChange } = useEditor();
  const simple = ["string", "text", "url", "email", "seo_title", "seo_description"].includes(list.item.type);
  return (
    <Reorder.Item value={itemKey} dragListener={false} dragControls={controls} className="flex list-none items-start gap-1" layout="position">
      {!locked && (
        <button
          type="button"
          aria-label={`Déplacer l'élément ${index + 1}`}
          onPointerDown={(e) => controls.start(e)}
          onKeyDown={(e) => {
            if (e.altKey && e.key === "ArrowUp" && index > 0) onMove(index, index - 1);
            if (e.altKey && e.key === "ArrowDown" && index < count - 1) onMove(index, index + 1);
          }}
          data-focus-ring
          className="mt-0.5 grid size-8 shrink-0 cursor-grab touch-none place-items-center rounded-md text-subtle hover:bg-surface-2 focus-ring max-sm:mt-0 max-sm:size-10"
        >
          <GripVertical className="size-4" />
        </button>
      )}
      <div className="min-w-0 flex-1">
        {simple ? (
          <Input
            aria-label={t("fields.item", { index: index + 1 })}
            value={typeof item === "string" ? item : item == null ? "" : String(item)}
            readOnly={locked}
            onChange={(e) => onChange(path, e.target.value)}
          />
        ) : (
          <FieldRenderer field={{ ...list.item, label: t("fields.item", { index: index + 1 }) }} path={path} value={item} />
        )}
      </div>
      {!locked && (
        <Button variant="ghost" size="icon" aria-label={t("fields.removeItem")} onClick={onRemove} className="max-sm:size-10">
          <X />
        </Button>
      )}
    </Reorder.Item>
  );
}

export function ListField({ field, path, value }: { field: FieldDef; path: Path; value: unknown }) {
  if (field.type !== "list") return null;
  return <ListFieldInner field={field} path={path} value={value} />;
}

function ListFieldInner({ field, path, value }: { field: ListFieldDef; path: Path; value: unknown }) {
  const { onChange, readOnly, errorFor } = useEditor();
  const items = Array.isArray(value) ? value : [];
  const locked = readOnly || field.readonly;
  const isObject = field.item.type === "object";
  const id = fieldId(path);
  const error = errorFor(path);

  // Clés stables : __key pour les objets, clés locales pour les valeurs simples.
  const scalarKeys = React.useRef<string[]>([]);
  if (!isObject) {
    while (scalarKeys.current.length < items.length) scalarKeys.current.push(newKey());
    scalarKeys.current.length = items.length;
  }
  const keys = items.map((item, i) => (isObject && isPlainObject(item) ? String(item[KEY] ?? i) : scalarKeys.current[i]!));

  const [expanded, setExpanded] = React.useState<Set<string>>(() => new Set(field.collapsed ? [] : keys));

  const move = (from: number, to: number) => {
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    if (!isObject) {
      const k = [...scalarKeys.current];
      const [mk] = k.splice(from, 1);
      k.splice(to, 0, mk!);
      scalarKeys.current = k;
    }
    onChange(path, next);
  };

  const remove = (index: number) => {
    if (!isObject) scalarKeys.current.splice(index, 1);
    onChange(
      path,
      items.filter((_, i) => i !== index),
    );
  };

  const add = () => {
    const blank = stripInternal(emptyValue(field.item));
    const key = newKey();
    const item = isObject ? { ...(blank as object), [KEY]: key } : blank;
    if (!isObject) scalarKeys.current.push(key);
    setExpanded((prev) => new Set(prev).add(key));
    onChange(path, [...items, item]);
    // Focus sur le premier champ du nouvel élément.
    requestAnimationFrame(() => {
      const container = document.getElementById(`${id}-list`);
      const last = container?.lastElementChild;
      (last?.querySelector("input, textarea, [contenteditable=true]") as HTMLElement | null)?.focus();
    });
  };

  const atMax = field.max !== undefined && items.length >= field.max;

  return (
    <div className="space-y-2" role="group" aria-labelledby={`${id}-label`}>
      <div className="flex min-h-8 items-center justify-between gap-3">
        <div className="min-w-0">
          <span id={`${id}-label`} className="text-sm font-medium">
            {field.label}
          </span>
          <span className="ml-2 text-xs text-subtle tabular-nums">{tn("list.count", items.length)}</span>
        </div>
        {isObject && items.length > 1 && (
          <Button
            variant="ghost"
            size="xs"
            onClick={() => setExpanded((prev) => (prev.size > 0 ? new Set() : new Set(keys)))}
            className="text-muted"
          >
            {expanded.size > 0 ? t("common.collapse") : t("common.expand")}
          </Button>
        )}
      </div>
      {field.description && <p className="-mt-1 text-xs text-muted">{field.description}</p>}

      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-5 text-center text-sm text-subtle">{t("fields.emptyList")}</p>
      ) : (
        <Reorder.Group
          id={`${id}-list`}
          axis="y"
          values={keys}
          onReorder={(order: string[]) => {
            const byKey = new Map(keys.map((k, i) => [k, items[i]]));
            if (!isObject) scalarKeys.current = order;
            onChange(
              path,
              order.map((k) => byKey.get(k)),
            );
          }}
          className={isObject ? "space-y-2" : "space-y-1.5"}
        >
          {items.map((item, index) =>
            isObject ? (
              <ObjectItem
                key={keys[index]}
                itemKey={keys[index]!}
                list={field}
                path={[...path, index]}
                item={item}
                index={index}
                count={items.length}
                expanded={expanded.has(keys[index]!)}
                onToggle={() =>
                  setExpanded((prev) => {
                    const next = new Set(prev);
                    if (next.has(keys[index]!)) next.delete(keys[index]!);
                    else next.add(keys[index]!);
                    return next;
                  })
                }
                onMove={move}
                onRemove={() => remove(index)}
                locked={locked}
              />
            ) : (
              <ScalarItem
                key={keys[index]}
                itemKey={keys[index]!}
                list={field}
                path={[...path, index]}
                item={item}
                index={index}
                count={items.length}
                onMove={move}
                onRemove={() => remove(index)}
                locked={locked}
              />
            ),
          )}
        </Reorder.Group>
      )}
      {error && (
        <p className="text-xs text-danger" role="alert">
          {error}
        </p>
      )}
      {!locked && (
        <Button variant="secondary" size="sm" onClick={add} disabled={atMax} className="max-sm:h-10">
          <Plus /> {t("fields.addItem")}
        </Button>
      )}
    </div>
  );
}
