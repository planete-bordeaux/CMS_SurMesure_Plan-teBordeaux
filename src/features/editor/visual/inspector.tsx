"use client";

import * as React from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Copy,
  CopyPlus,
  MousePointerClick,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import type { Field } from "@/lib/config/schema";
import type { Path } from "@/lib/content/document";
import type { Values } from "@/lib/content/values";
import { stripTags } from "@/lib/content/text";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { t, tn } from "@/lib/i18n";
import { fieldId } from "../editor-context";
import { getIn } from "../form-state";
import { FieldRenderer } from "../fields/field-renderer";
import { itemTitle } from "../fields/composite-fields";
import { describePath } from "./paths";
import { shownFields } from "@/lib/config/when";

const META_TYPES = new Set(["string", "text", "number", "select", "date"]);

/**
 * Panneau « zone de texte » du mode visuel : les champs de l'élément cliqué dans la page
 * (ou, sans sélection, tout le formulaire). Les champs en lecture seule deviennent une
 * ligne d'information discrète au lieu de cases grisées.
 */
export function Inspector({
  fields,
  values,
  selected,
  position,
  onPrevious,
  onNext,
  onClose,
  onCopy,
  onPaste,
  focusField = true,
  itemActions,
  onResetPosition,
  unmatchedCount,
  crumbs,
  onCrumb,
  stylePath,
  children,
}: {
  fields: Field[];
  values: Values;
  selected: Path | null;
  position: { index: number; count: number } | null;
  onPrevious: () => void;
  onNext: () => void;
  onClose: () => void;
  /** Copier la zone sélectionnée (bouton, élément de liste, bloc) ; la coller sur une autre zone. */
  onCopy?: () => void;
  onPaste?: () => void;
  /**
   * Le curseur va dans le champ (navigation depuis le panneau). Sélection faite dans la page : non, la main reste
   * dans la page (double-clic pour écrire, ⌘C / ⌘V pour copier-coller).
   */
  focusField?: boolean;
  /** Élément de liste sélectionné : le monter, le descendre, le dupliquer, le supprimer (comme la barre de la page). */
  itemActions?: {
    onUp?: () => void;
    onDown?: () => void;
    onDuplicate?: () => void;
    onRemove?: () => void;
  } | null;
  /** Élément posé librement : le remettre à sa place normale. */
  onResetPosition?: () => void;
  unmatchedCount: number;
  /** Blocs qui contiennent la sélection (du plus extérieur au plus intérieur) : un clic sélectionne le bloc. */
  crumbs?: Array<{ item: string; label: string }>;
  onCrumb?: (item: string) => void;
  /** Style réglable de l'élément sélectionné (data-triaina-style) : montré s'il ne fait pas déjà partie des champs. */
  stylePath?: Path | null;
  /** Formulaire complet, affiché sans sélection. */
  children: React.ReactNode;
}) {
  const panelRef = React.useRef<HTMLDivElement>(null);
  const described = selected ? describePath(fields, selected) : null;
  const selectedKey = selected?.join(".") ?? "";

  // Le champ de la zone sélectionnée est montré ; le curseur n'y va que si la sélection vient du panneau.
  React.useEffect(() => {
    if (!selected) return;
    const frame = requestAnimationFrame(() => {
      const wrapper = panelRef.current?.querySelector(`[data-field="${fieldId(selected)}"]`);
      const target = wrapper?.querySelector<HTMLElement>(
        '[contenteditable="true"], textarea:not([readonly]), input:not([readonly]):not([type="hidden"])',
      );
      if (focusField) target?.focus({ preventScroll: true });
      wrapper?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey]);

  if (!selected || !described) {
    return (
      <div className="space-y-4 p-4">
        <p className="flex items-start gap-2.5 rounded-lg border border-dashed border-border-strong px-3.5 py-3 text-sm text-muted">
          <MousePointerClick className="mt-0.5 size-4 shrink-0 text-accent-text" />
          {t("visual.hint")}
        </p>
        {unmatchedCount > 0 && (
          <p className="px-1 text-xs text-subtle">{tn("visual.notOnPage", unmatchedCount)}</p>
        )}
        <div className="space-y-4">{children}</div>
      </div>
    );
  }

  const { field, group } = described;
  const item = group ? getIn(values, group.path) : undefined;
  const itemFields = group && group.list.item.type === "object" ? group.list.item.fields : null;
  const title = group ? itemTitle(group.list, item, group.index) : field.label;
  const meta = itemFields?.filter((f) => !f.hidden && f.readonly && META_TYPES.has(f.type)) ?? [];
  const editable = itemFields ? shownFields(itemFields, item).filter((f) => !f.readonly) : [field];

  return (
    <div ref={panelRef} className="flex min-h-full flex-col">
      <div className="sticky top-0 z-10 flex items-start gap-2 border-b border-border bg-surface/95 px-4 py-3 backdrop-blur">
        <div className="min-w-0 flex-1">
          {crumbs && crumbs.length > 0 && onCrumb ? (
            <nav aria-label={t("visual.crumbs")} className="flex flex-wrap items-center gap-x-1 text-xs text-muted" data-crumbs>
              {crumbs.map((crumb) => (
                <React.Fragment key={crumb.item}>
                  <button type="button" onClick={() => onCrumb(crumb.item)} className="max-w-40 truncate rounded hover:text-foreground hover:underline focus-ring" data-focus-ring>
                    {crumb.label}
                  </button>
                  <ChevronRight className="size-3 shrink-0 text-subtle" aria-hidden />
                </React.Fragment>
              ))}
            </nav>
          ) : (
            <p className="text-xs text-muted">{group ? group.list.label : t("visual.edit")}</p>
          )}
          <h2 className="mt-0.5 line-clamp-2 text-sm font-semibold">{title}</h2>
        </div>
        {position && (
          <div className="flex shrink-0 items-center gap-0.5">
            <span className="mr-1 text-xs text-subtle tabular-nums">
              {t("visual.position", { index: position.index + 1, count: position.count })}
            </span>
            <Tooltip content={t("visual.previous")}>
              <Button
                size="icon-sm"
                variant="ghost"
                onClick={onPrevious}
                disabled={position.index === 0}
                aria-label={t("visual.previous")}
              >
                <ChevronLeft />
              </Button>
            </Tooltip>
            <Tooltip content={t("visual.next")}>
              <Button
                size="icon-sm"
                variant="ghost"
                onClick={onNext}
                disabled={position.index >= position.count - 1}
                aria-label={t("visual.next")}
              >
                <ChevronRight />
              </Button>
            </Tooltip>
          </div>
        )}
        {onCopy && (
          <Tooltip content={t("visual.copyHint")}>
            <Button size="icon-sm" variant="ghost" onClick={onCopy} aria-label={t("visual.copy")}>
              <Copy />
            </Button>
          </Tooltip>
        )}
        {onPaste && (
          <Tooltip content={t("visual.pasteHint")}>
            <Button size="icon-sm" variant="ghost" onClick={onPaste} aria-label={t("visual.paste")}>
              <ClipboardPaste />
            </Button>
          </Tooltip>
        )}
        <Tooltip content={t("visual.allFields")}>
          <Button size="icon-sm" variant="ghost" onClick={onClose} aria-label={t("visual.close")}>
            <X />
          </Button>
        </Tooltip>
      </div>

      {(itemActions || onResetPosition) && (
        <div className="flex flex-wrap gap-1.5 border-b border-border px-4 py-2.5" data-item-actions>
          {onResetPosition && (
            <Button size="sm" variant="ghost" onClick={onResetPosition}>
              <Undo2 /> {t("visual.resetPosition")}
            </Button>
          )}
          {itemActions && (
            <>
              <Button size="sm" variant="ghost" onClick={itemActions.onUp} disabled={!itemActions.onUp}>
                <ArrowUp /> {t("visual.up")}
              </Button>
              <Button size="sm" variant="ghost" onClick={itemActions.onDown} disabled={!itemActions.onDown}>
                <ArrowDown /> {t("visual.down")}
              </Button>
              {itemActions.onDuplicate && (
                <Button size="sm" variant="ghost" onClick={itemActions.onDuplicate}>
                  <CopyPlus /> {t("visual.duplicate")}
                </Button>
              )}
              {itemActions.onRemove && (
                <Button size="sm" variant="ghost" className="text-danger" onClick={itemActions.onRemove}>
                  <Trash2 /> {t("visual.remove")}
                </Button>
              )}
            </>
          )}
        </div>
      )}

      <div className="space-y-5 p-4">
        {meta.length > 0 && (
          <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            {meta.map((f) => {
              const value = getIn(item, [f.name]);
              if (value === undefined || value === null || value === "") return null;
              return (
                <div key={f.name} className="flex gap-1">
                  <dt className="text-subtle">{f.label} :</dt>
                  <dd className="max-w-64 truncate">{stripTags(String(value))}</dd>
                </div>
              );
            })}
          </dl>
        )}
        {editable.map((f) => {
          // Élément d'une liste de valeurs simples (ex. identifiant de section) : le champ est l'élément lui-même.
          const path = group && itemFields ? [...group.path, f.name] : selected;
          return <FieldRenderer key={path.join(".")} field={f} path={path} value={getIn(values, path)} />;
        })}
        {(() => {
          // Style de l'élément cliqué quand il vient d'ailleurs (ex. bandeau sélectionné par « l'ordre des sections ») :
          // on l'ajoute, sauf s'il est déjà dans les champs affichés.
          if (!stylePath) return null;
          const shownPaths = editable.map((f) => (group && itemFields ? [...group.path, f.name] : selected).join("."));
          const key = stylePath.join(".");
          if (shownPaths.some((p) => key === p || key.startsWith(`${p}.`))) return null;
          const styleField = describePath(fields, stylePath)?.field;
          if (!styleField || styleField.type !== "object") return null;
          return (
            <div className="border-t border-border pt-4" data-selection-style>
              {/* Style masqué du formulaire (ex. boîtes réglables d'un texte seul) : visible ici, sur l'élément sélectionné. */}
              <FieldRenderer key={key} field={{ ...styleField, collapsed: false, hidden: false }} path={stylePath} value={getIn(values, stylePath)} />
            </div>
          );
        })()}
      </div>

      <div className="mt-auto border-t border-border p-3">
        <Button variant="ghost" size="sm" onClick={onClose} className="w-full text-muted">
          {t("visual.allFields")}
        </Button>
      </div>
    </div>
  );
}
