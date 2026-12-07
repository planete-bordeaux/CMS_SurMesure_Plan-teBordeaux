import * as React from "react";
import { Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import { t, tn } from "@/lib/i18n";

export type CounterSpec = {
  value: number;
  /** Plage recommandée (SEO) : en dessous = court, au-dessus = trop long. */
  min?: number;
  max?: number;
  /** Limite stricte. */
  limit?: number;
};

function counterTone({ value, min, max, limit }: CounterSpec) {
  if (limit !== undefined && value > limit) return "danger";
  if (max !== undefined && value > max) return "danger";
  if (min !== undefined && value > 0 && value < min) return "warning";
  if (min !== undefined && max !== undefined && value >= min && value <= max) return "success";
  return "neutral";
}

export function FieldCounter({ spec, className }: { spec: CounterSpec; className?: string }) {
  const tone = counterTone(spec);
  const hint =
    tone === "danger"
      ? t("fields.tooLong")
      : tone === "warning"
        ? t("fields.tooShort")
        : tone === "success"
          ? t("fields.good")
          : undefined;
  const ceiling = spec.limit ?? spec.max;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-xs tabular-nums",
        tone === "danger" && "text-danger",
        tone === "warning" && "text-warning",
        tone === "success" && "text-success",
        tone === "neutral" && "text-subtle",
        className,
      )}
      aria-live="polite"
      title={hint}
    >
      {tone !== "neutral" && <span className="size-1.5 rounded-full bg-current" aria-hidden />}
      <span className="sr-only">{tn("fields.characters", spec.value)}</span>
      <span aria-hidden>
        {spec.value}
        {ceiling !== undefined && <span className="text-subtle"> / {ceiling}</span>}
      </span>
    </span>
  );
}

export interface FieldProps {
  id: string;
  label: React.ReactNode;
  description?: React.ReactNode;
  error?: string;
  required?: boolean;
  readOnly?: boolean;
  counter?: CounterSpec;
  /** Ne pas relier le libellé via htmlFor (groupes, listes). */
  asGroup?: boolean;
  className?: string;
  children: React.ReactNode;
}

/** Enveloppe d'un champ : libellé, aide, compteur et message d'erreur accessibles. */
export function Field({
  id,
  label,
  description,
  error,
  required,
  readOnly,
  counter,
  asGroup,
  className,
  children,
}: FieldProps) {
  const LabelTag = asGroup ? "span" : "label";
  return (
    <div className={cn("group/field flex flex-col gap-1.5", className)} data-invalid={error ? "" : undefined} data-field={id}>
      <div className="flex min-h-5 items-end justify-between gap-3">
        <LabelTag
          {...(asGroup ? { id: `${id}-label` } : { htmlFor: id })}
          className="flex items-center gap-1.5 text-sm font-medium text-foreground"
        >
          {label}
          {required && (
            <span className="text-danger" aria-hidden>
              *
            </span>
          )}
          {required && <span className="sr-only">({t("common.required")})</span>}
          {readOnly && <Lock className="size-3 text-subtle" aria-label={t("common.readonly")} />}
        </LabelTag>
        {counter && <FieldCounter spec={counter} />}
      </div>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : description ? (
        <p id={`${id}-description`} className="text-xs leading-relaxed text-muted">
          {description}
        </p>
      ) : null}
    </div>
  );
}

/** Attributs ARIA à poser sur le contrôle enveloppé par <Field>. */
export function fieldAria(id: string, { error, description }: { error?: string; description?: unknown }) {
  return {
    id,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? `${id}-error` : description ? `${id}-description` : undefined,
  } as const;
}
