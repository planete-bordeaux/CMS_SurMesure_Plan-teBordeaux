"use client";

import * as React from "react";
import { UploadCloud } from "lucide-react";
import { cn } from "@/lib/utils";

/** Zone de dépôt de fichiers (glisser-déposer ou clic / clavier). */
export function Dropzone({
  onFiles,
  accept,
  multiple = true,
  disabled,
  title,
  hint,
  className,
}: {
  onFiles: (files: File[]) => void;
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  title: string;
  hint?: string;
  className?: string;
}) {
  const [over, setOver] = React.useState(false);
  const input = React.useRef<HTMLInputElement>(null);
  const depth = React.useRef(0);

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      data-focus-ring
      onClick={() => input.current?.click()}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          input.current?.click();
        }
      }}
      onDragEnter={(e) => {
        e.preventDefault();
        depth.current++;
        setOver(true);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={() => {
        depth.current--;
        if (depth.current <= 0) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        depth.current = 0;
        setOver(false);
        if (!disabled) onFiles(Array.from(e.dataTransfer.files));
      }}
      className={cn(
        "flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border-strong bg-surface px-6 py-8 text-center",
        "transition-[background-color,border-color,transform] duration-200 ease-out focus-ring",
        "hover:border-[color-mix(in_oklab,var(--accent)_45%,var(--border-strong))] hover:bg-surface-2/60",
        over && "scale-[1.01] border-accent bg-accent-soft",
        disabled && "pointer-events-none opacity-50",
        className,
      )}
    >
      <span
        className={cn(
          "grid size-10 place-items-center rounded-full bg-surface-2 text-muted ring-1 ring-border transition-colors",
          over && "bg-accent text-accent-foreground ring-transparent",
        )}
      >
        <UploadCloud className="size-5" />
      </span>
      <span className="text-sm font-medium">{title}</span>
      {hint && <span className="text-xs text-muted">{hint}</span>}
      <input
        ref={input}
        type="file"
        className="hidden"
        accept={accept}
        multiple={multiple}
        onChange={(e) => {
          if (e.target.files?.length) onFiles(Array.from(e.target.files));
          e.target.value = "";
        }}
      />
    </div>
  );
}
