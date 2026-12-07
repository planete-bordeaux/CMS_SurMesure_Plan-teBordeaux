"use client";

import * as React from "react";
import { AtSign, Braces, CircleCheck, Link2, Paperclip, X } from "lucide-react";
import type { Field as FieldDef } from "@/lib/config/schema";
import { Field, fieldAria } from "@/components/app/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ColorInput } from "@/components/app/color-input";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import type { Path } from "@/lib/content/document";
import { acceptsUpload } from "@/lib/content/link-field";
import { jsonProblem } from "@/lib/content/validate";
import { fieldId, useEditor } from "../editor-context";

/** Plages recommandées pour les champs SEO (compteurs). */
export const SEO_RANGES = {
  seo_title: { min: 50, max: 60 },
  seo_description: { min: 120, max: 160 },
} as const;

type Props = { field: FieldDef; path: Path; value: unknown; label?: React.ReactNode };

function counterFor(field: FieldDef, text: string) {
  if (field.type === "seo_title" || field.type === "seo_description") {
    const range = SEO_RANGES[field.type];
    return { value: [...text].length, min: field.min ?? range.min, max: field.max ?? range.max };
  }
  if (field.max !== undefined) return { value: [...text].length, limit: field.max };
  return undefined;
}

function describe(field: FieldDef) {
  if (field.description) return field.description;
  if (field.type === "seo_title" || field.type === "seo_description") {
    const range = SEO_RANGES[field.type];
    return t("fields.recommended", { min: field.min ?? range.min, max: field.max ?? range.max });
  }
  return undefined;
}

export function TextField({ field, path, value, label }: Props) {
  const { onChange, onBlur, errorFor, readOnly, dir, pickMedia, media } = useEditor();
  const id = fieldId(path);
  const text = typeof value === "string" ? value : value == null ? "" : String(value);
  const error = errorFor(path);
  const description = describe(field);
  const locked = readOnly || field.readonly;
  const multiline = field.type === "text" || field.type === "seo_description";
  const aria = fieldAria(id, { error, description });

  return (
    <Field
      id={id}
      label={label ?? field.label}
      description={description}
      error={error}
      required={field.required}
      readOnly={field.readonly}
      counter={counterFor(field, text)}
    >
      {multiline ? (
        <Textarea
          {...aria}
          dir={dir}
          value={text}
          readOnly={locked}
          placeholder={field.placeholder}
          minRows={field.type === "text" && "rows" in field && field.rows ? field.rows : 2}
          onChange={(e) => onChange(path, e.target.value)}
          onBlur={() => onBlur(path)}
        />
      ) : (
        <div className="space-y-2">
        <Input
          {...aria}
          dir={field.type === "url" || field.type === "email" ? "ltr" : dir}
          type={field.type === "email" ? "email" : field.type === "url" ? "url" : "text"}
          inputMode={field.type === "email" ? "email" : field.type === "url" ? "url" : undefined}
          autoComplete="off"
          spellCheck={field.type === "url" || field.type === "email" ? false : undefined}
          value={text}
          readOnly={locked}
          placeholder={field.placeholder ?? (field.type === "url" ? "https://" : undefined)}
          leading={field.type === "url" ? <Link2 /> : field.type === "email" ? <AtSign /> : undefined}
          onChange={(e) => onChange(path, e.target.value)}
          onBlur={() => onBlur(path)}
        />
        {media && acceptsUpload(field) && !locked && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={async () => {
              const picked = await pickMedia({ kind: "file", accept: "accept" in field && field.accept ? field.accept : ["pdf"], current: text.startsWith(media.public_path) ? text : null });
              if (picked !== null) onChange(path, picked);
            }}
          >
            <Paperclip /> {t("fields.uploadFile")}
          </Button>
        )}
        </div>
      )}
    </Field>
  );
}

export function NumberField({ field, path, value, label }: Props) {
  const { onChange, onBlur, errorFor, readOnly } = useEditor();
  const id = fieldId(path);
  const error = errorFor(path);
  const [draft, setDraft] = React.useState(value === null || value === undefined ? "" : String(value));
  React.useEffect(() => {
    const parsed = draft.trim() === "" ? null : Number(draft.replace(",", "."));
    if (parsed !== value) setDraft(value === null || value === undefined ? "" : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const slider = field.type === "number" && field.slider && field.min !== undefined && field.max !== undefined;
  const unit = field.type === "number" ? field.unit : undefined;
  if (slider) {
    // Réglage de style (taille, zoom, espacement…) : curseur + valeur ; vide = réglage d'origine du site.
    const step = (field.type === "number" && field.step) || 1;
    const numeric = typeof value === "number" ? value : undefined;
    const locked = readOnly || field.readonly;
    return (
      <Field id={id} label={label ?? field.label} description={field.description} error={error} required={field.required} readOnly={field.readonly}>
        <div className="flex items-center gap-2.5" data-slider-field>
          <input
            {...fieldAria(id, { error, description: field.description })}
            type="range"
            min={field.min}
            max={field.max}
            step={step}
            value={numeric ?? (field.type === "number" && typeof field.default === "number" ? field.default : (field.min! + field.max!) / 2)}
            disabled={locked}
            className={`h-1.5 min-w-0 flex-1 cursor-pointer accent-[var(--accent)] ${numeric === undefined ? "opacity-50" : ""}`}
            onChange={(e) => onChange(path, Number(e.target.value))}
            onBlur={() => onBlur(path)}
          />
          <span className="w-14 shrink-0 text-right text-sm tabular-nums">{numeric === undefined ? t("fields.styleDefault") : `${numeric}${unit ?? ""}`}</span>
          {numeric !== undefined && !locked && (
            <Button variant="ghost" size="icon-xs" aria-label={t("fields.styleReset")} onClick={() => onChange(path, null)}>
              <X />
            </Button>
          )}
        </div>
      </Field>
    );
  }
  return (
    <Field id={id} label={label ?? field.label} description={field.description} error={error} required={field.required} readOnly={field.readonly}>
      <Input
        {...fieldAria(id, { error, description: field.description })}
        type="text"
        inputMode="decimal"
        value={draft}
        readOnly={readOnly || field.readonly}
        placeholder={field.placeholder}
        className="tabular-nums sm:max-w-48"
        onChange={(e) => {
          setDraft(e.target.value);
          const raw = e.target.value.trim().replace(",", ".");
          onChange(path, raw === "" ? null : Number.isFinite(Number(raw)) ? Number(raw) : raw);
        }}
        onBlur={() => onBlur(path)}
      />
    </Field>
  );
}

export function BooleanField({ field, path, value, label }: Props) {
  const { onChange, readOnly } = useEditor();
  const id = fieldId(path);
  const checked = value === true;
  return (
    <div className="flex items-start justify-between gap-4 rounded-lg border border-border bg-surface px-3.5 py-3">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-medium">
          {label ?? field.label}
        </label>
        {field.description && <p className="mt-0.5 text-xs text-muted">{field.description}</p>}
      </div>
      <div className="flex items-center gap-2.5">
        <span className="text-xs text-muted" aria-hidden>
          {checked ? t("fields.on") : t("fields.off")}
        </span>
        <Switch id={id} checked={checked} disabled={readOnly || field.readonly} onCheckedChange={(v) => onChange(path, v)} />
      </div>
    </div>
  );
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function SelectField({ field, path, value, label }: Props) {
  const { onChange, errorFor, readOnly } = useEditor();
  if (field.type !== "select") return null;
  const id = fieldId(path);
  const error = errorFor(path);
  const current = value === null || value === undefined || value === "" ? undefined : String(value);
  const locked = readOnly || field.readonly;
  // Palette (couleurs de la charte du site) : pastilles plutôt qu'une liste.
  const swatch = (o: (typeof field.options)[number]) => o.color ?? (HEX.test(String(o.value)) ? String(o.value) : null);
  if (field.options.length <= 24 && field.options.every((o) => swatch(o))) {
    return (
      <Field id={id} label={label ?? field.label} description={field.description} error={error} required={field.required} readOnly={field.readonly}>
        <div role="radiogroup" id={id} aria-label={typeof field.label === "string" ? field.label : undefined} className="flex flex-wrap items-center gap-1.5" data-swatches>
          {field.options.map((option) => {
            const active = current === String(option.value);
            return (
              <button
                key={String(option.value)}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={option.label}
                title={option.label}
                disabled={locked}
                onClick={() => onChange(path, option.value)}
                className={`size-7 rounded-full border border-border-strong shadow-xs transition-transform focus-ring disabled:opacity-50 ${active ? "ring-2 ring-accent ring-offset-2 ring-offset-surface" : "hover:scale-110"}`}
                style={{ background: swatch(option)! }}
              />
            );
          })}
          {current !== undefined && !field.required && !locked && (
            <Button variant="ghost" size="xs" onClick={() => onChange(path, "")}>
              {t("fields.styleReset")}
            </Button>
          )}
        </div>
      </Field>
    );
  }
  return (
    <Field id={id} label={label ?? field.label} description={field.description} error={error} required={field.required} readOnly={field.readonly}>
      <div className="flex items-center gap-2 sm:max-w-sm">
        <Select
          value={current ?? ""}
          disabled={readOnly || field.readonly}
          onValueChange={(v) => {
            const option = field.options.find((o) => String(o.value) === v);
            onChange(path, option ? option.value : v);
          }}
        >
          <SelectTrigger id={id} aria-invalid={error ? true : undefined}>
            <SelectValue placeholder={field.placeholder ?? t("fields.selectPlaceholder")} />
          </SelectTrigger>
          <SelectContent>
            {field.options.map((option) => (
              <SelectItem key={String(option.value)} value={String(option.value)}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {current !== undefined && !field.required && !readOnly && !field.readonly && (
          <Button variant="ghost" size="icon" aria-label={t("common.remove")} onClick={() => onChange(path, "")}>
            <X />
          </Button>
        )}
      </div>
    </Field>
  );
}

export function DateField({ field, path, value, label }: Props) {
  const { onChange, onBlur, errorFor, readOnly } = useEditor();
  const id = fieldId(path);
  const error = errorFor(path);
  const text = typeof value === "string" ? value : "";
  // On édite la partie date ; une éventuelle heure d'origine est conservée.
  const datePart = text.slice(0, 10);
  const timePart = text.length > 10 ? text.slice(10) : "";
  return (
    <Field id={id} label={label ?? field.label} description={field.description} error={error} required={field.required} readOnly={field.readonly}>
      <Input
        {...fieldAria(id, { error, description: field.description })}
        type="date"
        value={datePart}
        readOnly={readOnly || field.readonly}
        className="sm:max-w-48"
        onChange={(e) => onChange(path, e.target.value ? `${e.target.value}${timePart}` : "")}
        onBlur={() => onBlur(path)}
      />
    </Field>
  );
}

export function ColorField({ field, path, value, label }: Props) {
  const { onChange, errorFor, readOnly } = useEditor();
  const id = fieldId(path);
  const error = errorFor(path);
  return (
    <Field id={id} label={label ?? field.label} description={field.description} error={error} required={field.required} readOnly={field.readonly}>
      <ColorInput
        id={id}
        value={typeof value === "string" ? value : ""}
        onChange={(v) => onChange(path, v)}
        disabled={readOnly || field.readonly}
        aria-invalid={error ? true : undefined}
      />
    </Field>
  );
}

/**
 * Champ JSON (données structurées schema.org…) : texte à chasse fixe, contrôle en direct, mise en forme en un clic.
 * La valeur reste le texte saisi (le site le relit avec JSON.parse).
 */
export function JsonField({ field, path, value, label }: Props) {
  const { onChange, onBlur, errorFor, readOnly } = useEditor();
  const id = fieldId(path);
  const text = typeof value === "string" ? value : value == null ? "" : JSON.stringify(value, null, 2);
  const locked = readOnly || field.readonly;
  const problem = text.trim() ? jsonProblem(text) : null;
  const error = errorFor(path) ?? (problem ? t("fields.invalidJson", { detail: problem }) : undefined);
  const aria = fieldAria(id, { error, description: field.description });
  return (
    <Field id={id} label={label ?? field.label} description={field.description} error={error} required={field.required} readOnly={field.readonly}>
      <div className="space-y-1.5">
        <Textarea
          {...aria}
          dir="ltr"
          spellCheck={false}
          value={text}
          readOnly={locked}
          placeholder={field.placeholder ?? '{ "@context": "https://schema.org", "@type": "…" }'}
          minRows={"rows" in field && field.rows ? field.rows : 6}
          className="font-mono text-xs leading-relaxed"
          onChange={(e) => onChange(path, e.target.value)}
          onBlur={() => onBlur(path)}
        />
        <div className="flex items-center gap-2">
          {text.trim() && !problem && (
            <span className="flex items-center gap-1 text-xs text-success">
              <CircleCheck className="size-3.5" /> {t("fields.jsonValid")}
            </span>
          )}
          {!locked && text.trim() && !problem && (
            <Button type="button" size="xs" variant="ghost" className="ml-auto" onClick={() => onChange(path, JSON.stringify(JSON.parse(text), null, 2))}>
              <Braces /> {t("fields.jsonFormat")}
            </Button>
          )}
        </div>
      </div>
    </Field>
  );
}
