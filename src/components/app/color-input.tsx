"use client";

import * as React from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { normalizeHex } from "@/lib/color";
import { t } from "@/lib/i18n";

/** Pastille (sélecteur natif) + saisie hexadécimale. */
export function ColorInput({
  value,
  onChange,
  id,
  disabled,
  className,
  ...aria
}: {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  disabled?: boolean;
  className?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) {
  const [draft, setDraft] = React.useState(value);
  React.useEffect(() => setDraft(value), [value]);
  const valid = normalizeHex(draft);
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <label
        className={cn(
          "relative size-10 shrink-0 cursor-pointer overflow-hidden rounded-md shadow-xs ring-1 ring-border-strong ring-inset sm:size-8",
          "focus-within:shadow-focus",
          disabled && "pointer-events-none opacity-60",
        )}
        style={{ background: valid ?? "transparent" }}
      >
        <span className="sr-only">{t("fields.selectPlaceholder")}</span>
        <input
          type="color"
          value={valid ?? "#000000"}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          className="absolute inset-0 cursor-pointer opacity-0"
          tabIndex={-1}
          aria-hidden
        />
      </label>
      <Input
        id={id}
        value={draft}
        disabled={disabled}
        placeholder={t("fields.colorPlaceholder")}
        spellCheck={false}
        autoComplete="off"
        className="font-mono uppercase sm:w-32"
        maxLength={7}
        onChange={(e) => {
          const next = e.target.value.startsWith("#") ? e.target.value : `#${e.target.value}`;
          setDraft(next);
          const hex = normalizeHex(next);
          if (hex) onChange(hex);
        }}
        onBlur={() => setDraft(value)}
        {...aria}
      />
    </div>
  );
}
