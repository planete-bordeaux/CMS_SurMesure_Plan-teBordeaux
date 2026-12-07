"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { inputBase } from "./input";

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** Ajuste la hauteur au contenu (entre minRows et maxRows). */
  autoGrow?: boolean;
  minRows?: number;
  maxRows?: number;
}

function Textarea({
  className,
  autoGrow = true,
  minRows = 3,
  maxRows = 16,
  onInput,
  ref,
  ...props
}: TextareaProps & { ref?: React.Ref<HTMLTextAreaElement> }) {
  const inner = React.useRef<HTMLTextAreaElement>(null);
  React.useImperativeHandle(ref, () => inner.current as HTMLTextAreaElement);

  const resize = React.useCallback(() => {
    const el = inner.current;
    if (!el || !autoGrow) return;
    const line = parseFloat(getComputedStyle(el).lineHeight) || 20;
    const padding = 16;
    el.style.height = "auto";
    const height = Math.min(Math.max(el.scrollHeight, minRows * line + padding), maxRows * line + padding);
    el.style.height = `${height}px`;
    el.style.overflowY = el.scrollHeight > height ? "auto" : "hidden";
  }, [autoGrow, minRows, maxRows]);

  React.useLayoutEffect(resize, [resize, props.value]);

  return (
    <textarea
      ref={inner}
      data-slot="textarea"
      data-focus-ring
      rows={minRows}
      onInput={(e) => {
        resize();
        onInput?.(e);
      }}
      className={cn(inputBase, "block resize-none px-3 py-2 leading-relaxed sm:px-2.5 sm:py-1.5", className)}
      {...props}
    />
  );
}

export { Textarea };
