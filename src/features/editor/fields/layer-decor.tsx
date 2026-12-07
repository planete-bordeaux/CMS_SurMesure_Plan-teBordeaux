"use client";

import * as React from "react";
import { Undo2 } from "lucide-react";
import type { Field as FieldDef } from "@/lib/config/schema";
import type { Path } from "@/lib/content/document";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { t, tn } from "@/lib/i18n";
import { fieldId, useEditor } from "../editor-context";
import { ListField, itemTitle } from "./composite-fields";

/**
 * Décorations de l'édition en couches (saisons, langue par défaut) : origine de la valeur héritée,
 * retour à l'héritage, personnalisation d'une liste, masquage d'un objet. Sans `layering`
 * (contenu ni saisonnier ni traduit avec repli), rien n'est ajouté.
 */

const hasIndex = (path: Path) => path.some((part) => typeof part === "number");

function SeasonDot({ color }: { color: string }) {
  return <span aria-hidden className="inline-block size-2 rounded-full align-middle" style={{ background: color }} />;
}

/** Valeur simple : grisée si héritée, avec son origine ; bouton de retour si personnalisée pour la saison. */
export function LeafLayer({ path, children }: { path: Path; children: React.ReactNode }) {
  const { layering, readOnly } = useEditor();
  if (!layering || hasIndex(path)) return <>{children}</>;
  const own = layering.isOwn(path);
  const source = layering.source(path);
  const season = layering.season;

  if (!own && source) {
    return (
      <div data-inherited className="space-y-1.5 [&_.tiptap]:text-subtle [&_input:not([type=checkbox])]:text-subtle [&_textarea]:text-subtle">
        {children}
        <p className="text-xs text-subtle">{source.fallback ? t("seasons.editor.fallbackFrom", { language: source.label }) : t("seasons.editor.inheritedFrom", { source: source.label })}</p>
      </div>
    );
  }
  if (own && season && source) {
    return (
      <div data-overridden className="space-y-1.5">
        {children}
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
          <span className="inline-flex items-center gap-1.5">
            <SeasonDot color={season.color} /> {t("seasons.editor.customizedFor", { season: season.label })}
          </span>
          {!readOnly && (
            <button
              type="button"
              onClick={() => layering.revert(path)}
              data-focus-ring
              className="inline-flex items-center gap-1 rounded-sm text-accent-text underline-offset-2 hover:underline focus-ring"
            >
              <Undo2 className="size-3" /> {t("seasons.editor.revert")}
            </button>
          )}
        </p>
      </div>
    );
  }
  return <>{children}</>;
}

/** Liste : héritée en lecture seule (à personnaliser d'un bloc), ou personnalisée avec retour à l'héritage. */
export function ListLayer({ field, path, value }: { field: FieldDef; path: Path; value: unknown }) {
  const { layering, readOnly } = useEditor();
  const plain = <ListField field={field} path={path} value={value} />;
  if (!layering || hasIndex(path) || field.type !== "list") return plain;
  const own = layering.isOwn(path);
  const source = layering.source(path);
  const items = Array.isArray(value) ? value : [];

  if (!own && source) {
    const list = field;
    return (
      <div data-inherited className="space-y-2" id={fieldId(path)} tabIndex={-1}>
        <p className="text-sm font-medium">{field.label}</p>
        <div className="rounded-lg border border-dashed border-border bg-surface-2/40 p-3">
          <p className="text-xs text-subtle">{t("seasons.editor.listInherited", { source: source.label })}</p>
          {items.length === 0 ? (
            <p className="mt-2 text-sm text-subtle">{t("seasons.editor.listEmpty")}</p>
          ) : (
            <ol className="mt-2 space-y-1 text-sm text-subtle">
              {items.map((item, index) => (
                <li key={index} className="truncate">
                  {index + 1}. {itemTitle(list, item, index)}
                </li>
              ))}
            </ol>
          )}
          {!readOnly && !field.readonly && (
            <Button variant="secondary" size="sm" className="mt-3" onClick={() => layering.personalize(path, items)}>
              {t("seasons.editor.personalize")}
            </Button>
          )}
        </div>
      </div>
    );
  }
  if (own && source && layering.season && !readOnly) {
    return (
      <div data-overridden className="space-y-2">
        {plain}
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
          <span className="inline-flex items-center gap-1.5">
            <SeasonDot color={layering.season.color} /> {t("seasons.editor.customizedFor", { season: layering.season.label })}
          </span>
          <button
            type="button"
            onClick={() => layering.revert(path)}
            data-focus-ring
            className="inline-flex items-center gap-1 rounded-sm text-accent-text underline-offset-2 hover:underline focus-ring"
          >
            <Undo2 className="size-3" /> {t("seasons.editor.revertList")}
          </button>
        </p>
      </div>
    );
  }
  return plain;
}

/** Masquage d'un objet (ou de certains de ses éléments) pendant la saison modifiée. */
export function ObjectMasking({ field, path }: { field: FieldDef; path: Path }) {
  const { layering, readOnly } = useEditor();
  if (!layering || layering.kind !== "season" || !layering.season || hasIndex(path) || field.type !== "object") return null;
  const season = layering.season;
  const hidden = layering.layerValue([...path, "hidden"]) === true;
  const removed = new Set(
    (Array.isArray(layering.layerValue([...path, "hiddenFields"])) ? (layering.layerValue([...path, "hiddenFields"]) as unknown[]) : []).filter((v): v is string => typeof v === "string"),
  );
  const id = `${fieldId(path)}-hide`;
  const children = field.fields.filter((child) => !child.hidden && !child.readonly);
  // Le référencement a sa propre version par saison : on ne masque pas ses balises.
  if (field.fields.some((child) => child.type === "seo_title" || child.type === "seo_description")) return null;

  return (
    <div className="space-y-3 rounded-lg bg-surface-2/60 px-3 py-3" data-masking>
      <div className="flex items-start gap-3">
        <Switch
          id={id}
          checked={hidden}
          disabled={readOnly}
          onCheckedChange={(checked) => layering.setLayer([...path, "hidden"], checked)}
          aria-describedby={`${id}-help`}
        />
        <div className="min-w-0">
          <label htmlFor={id} className="text-sm font-medium">
            {t("seasons.editor.hide", { season: season.label })}
          </label>
          <p id={`${id}-help`} className="text-xs text-muted">
            {t("seasons.editor.hideHelp")}
          </p>
        </div>
      </div>
      {!hidden && children.length > 1 && (
        <fieldset className="space-y-2">
          <legend className="text-xs font-medium text-muted">{t("seasons.editor.hiddenFields", { season: season.label })}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {children.map((child) => {
              const boxId = `${id}-${child.name}`;
              return (
                <label key={child.name} htmlFor={boxId} className={cn("flex items-center gap-2 text-sm", readOnly && "opacity-60")}>
                  <Checkbox
                    id={boxId}
                    checked={removed.has(child.name)}
                    disabled={readOnly}
                    onCheckedChange={(checked) => {
                      const next = new Set(removed);
                      if (checked === true) next.add(child.name);
                      else next.delete(child.name);
                      layering.setLayer([...path, "hiddenFields"], [...next]);
                    }}
                  />
                  {child.label}
                </label>
              );
            })}
          </div>
        </fieldset>
      )}
    </div>
  );
}

/** Barre « Version modifiée » : Commun et une entrée par saison, avec le nombre de champs personnalisés. */
export function SeasonBar({
  seasons,
  target,
  counts,
  language,
  onSelect,
}: {
  seasons: Array<{ id: string; label: string; color: string }>;
  target: string | null;
  counts: Record<string, number>;
  language: string | null;
  onSelect: (id: string | null) => void;
}) {
  const current = seasons.find((s) => s.id === target);
  const entries: Array<{ id: string | null; label: string; color?: string; count?: number }> = [
    { id: null, label: t("seasons.editor.common") },
    ...seasons.map((s) => ({ id: s.id, label: s.label, color: s.color, count: counts[s.id] ?? 0 })),
  ];
  const help = current
    ? language
      ? t("seasons.editor.seasonHelpFallback", { season: current.label, language })
      : t("seasons.editor.seasonHelp", { season: current.label })
    : t("seasons.editor.commonHelp");
  return (
    <div className="space-y-2" data-season-bar>
      <div role="radiogroup" aria-label={t("seasons.editor.bar")} className="flex flex-wrap gap-1 rounded-xl bg-surface-2 p-1 ring-1 ring-border ring-inset">
        {entries.map((entry) => (
          <button
            key={entry.id ?? "common"}
            type="button"
            role="radio"
            aria-checked={target === entry.id}
            onClick={() => onSelect(entry.id)}
            data-focus-ring
            data-season={entry.id ?? "common"}
            className="flex min-h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium text-muted transition-all hover:text-foreground focus-ring aria-checked:bg-surface aria-checked:text-foreground aria-checked:shadow-sm max-sm:min-h-11"
          >
            {entry.color && <SeasonDot color={entry.color} />}
            {entry.label}
            {entry.count ? (
              <span className="rounded-full bg-accent-soft px-1.5 text-xs text-accent-text" title={tn("seasons.editor.customized", entry.count)}>
                {entry.count}
              </span>
            ) : null}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted" role="status">
        {help}
      </p>
    </div>
  );
}
