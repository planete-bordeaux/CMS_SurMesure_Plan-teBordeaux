"use client";

import * as React from "react";
import { FileText, ImageIcon, Replace, Trash2 } from "lucide-react";
import type { Field as FieldDef } from "@/lib/config/schema";
import type { Path } from "@/lib/content/document";
import { mediaSrc } from "@/lib/media-src";
import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { fieldId, useEditor } from "../editor-context";

/** Champ image ou fichier : aperçu, choix dans la médiathèque, retrait. */
export function MediaField({ field, path, value, label }: { field: FieldDef; path: Path; value: unknown; label?: React.ReactNode }) {
  const { onChange, errorFor, readOnly, pickMedia, siteSlug, media } = useEditor();
  const id = fieldId(path);
  const error = errorFor(path);
  const current = typeof value === "string" && value ? value : null;
  const locked = readOnly || field.readonly;
  const isImage = field.type === "image";
  const src = isImage ? mediaSrc(siteSlug, media, current) : null;
  const name = current?.split("/").pop();
  const [broken, setBroken] = React.useState(false);
  React.useEffect(() => setBroken(false), [src]);

  const choose = async () => {
    const picked = await pickMedia({ kind: isImage ? "image" : "file", accept: "accept" in field ? field.accept : undefined, current });
    if (picked !== null) onChange(path, picked);
  };

  return (
    <Field id={id} asGroup label={label ?? field.label} description={field.description} error={error} required={field.required} readOnly={field.readonly}>
      {current ? (
        <div className="flex items-center gap-3 rounded-lg border border-border bg-surface p-2 pr-3 shadow-xs">
          {isImage ? (
            <button
              type="button"
              onClick={locked ? undefined : choose}
              className="relative size-16 shrink-0 overflow-hidden rounded-md bg-surface-2 ring-1 ring-border focus-ring sm:h-16 sm:w-24"
              data-focus-ring
              aria-label={`${t("fields.replace")} ${name ?? ""}`}
              disabled={locked}
            >
              {src && !broken ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={src} alt="" className="size-full object-cover" onError={() => setBroken(true)} />
              ) : (
                <ImageIcon className="absolute inset-0 m-auto size-5 text-subtle" />
              )}
            </button>
          ) : (
            <span className="grid size-10 shrink-0 place-items-center rounded-md bg-surface-2 text-muted ring-1 ring-border">
              <FileText className="size-5" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium" id={`${id}-name`}>
              {name}
            </p>
            <p className="truncate font-mono text-xs text-subtle">{current}</p>
          </div>
          {!locked && (
            <div className="flex shrink-0 items-center gap-1">
              <Button size="sm" variant="ghost" onClick={choose} aria-describedby={`${id}-name`}>
                <Replace />
                <span className="max-sm:sr-only">{t("fields.replace")}</span>
              </Button>
              <Button size="icon-sm" variant="destructive-ghost" onClick={() => onChange(path, "")} aria-label={`${t("common.remove")} ${name ?? ""}`}>
                <Trash2 />
              </Button>
            </div>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={choose}
          disabled={locked}
          data-focus-ring
          aria-labelledby={`${id}-label`}
          className="flex h-20 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border-strong bg-surface text-sm text-muted transition-colors hover:border-[color-mix(in_oklab,var(--accent)_45%,var(--border-strong))] hover:bg-surface-2/60 hover:text-foreground focus-ring disabled:pointer-events-none disabled:opacity-60"
        >
          {isImage ? <ImageIcon className="size-4" /> : <FileText className="size-4" />}
          {isImage ? t("fields.chooseImage") : t("fields.chooseFile")}
        </button>
      )}
    </Field>
  );
}
