import * as React from "react";
import { cn } from "@/lib/utils";

export const inputBase = [
  "w-full min-w-0 rounded-md border border-input bg-surface text-[16px] text-foreground shadow-xs sm:text-sm",
  "transition-[border-color,box-shadow,background-color] duration-150 ease-out",
  "hover:border-border-strong focus-visible:border-[color-mix(in_oklab,var(--accent)_65%,transparent)] focus-ring",
  "disabled:cursor-not-allowed disabled:opacity-60 read-only:bg-surface-2 read-only:text-muted read-only:shadow-none",
  "aria-invalid:border-danger aria-invalid:focus-visible:[--ring:color-mix(in_oklab,var(--danger)_55%,transparent)]",
];

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  /** Élément affiché à gauche (icône). */
  leading?: React.ReactNode;
  /** Élément affiché à droite (compteur, bouton…). */
  trailing?: React.ReactNode;
}

function Input({
  className,
  type = "text",
  leading,
  trailing,
  ...props
}: InputProps & { ref?: React.Ref<HTMLInputElement> }) {
  const input = (
    <input
      type={type}
      data-slot="input"
      data-focus-ring
      className={cn(
        inputBase,
        "h-10 px-3 sm:h-8 sm:px-2.5",
        leading && "pl-8 sm:pl-8",
        trailing && "pr-9",
        !leading && !trailing && className,
      )}
      {...props}
    />
  );
  if (!leading && !trailing) return input;
  return (
    <div className={cn("relative flex items-center", className)}>
      {leading && (
        <span className="pointer-events-none absolute left-2.5 flex text-subtle [&_svg]:size-4">{leading}</span>
      )}
      {input}
      {trailing && <span className="absolute right-1.5 flex items-center">{trailing}</span>}
    </div>
  );
}

export { Input };
