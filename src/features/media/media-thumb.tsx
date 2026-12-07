"use client";

import * as React from "react";
import { FileText, ImageOff } from "lucide-react";
import type { MediaItem } from "@/server/services/media";
import { cn } from "@/lib/utils";

/** Vignette d'un média (image chargée à la demande, icône pour les documents). */
export function MediaThumb({ item, className }: { item: Pick<MediaItem, "kind" | "url" | "ext" | "name">; className?: string }) {
  const [broken, setBroken] = React.useState(false);
  return (
    <div
      className={cn(
        "relative flex items-center justify-center overflow-hidden bg-surface-2",
        item.ext === "svg" && "bg-[conic-gradient(var(--surface-2)_25%,var(--surface)_0_50%,var(--surface-2)_0_75%,var(--surface)_0)] bg-size-[16px_16px]",
        className,
      )}
    >
      {item.kind === "image" && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={item.url}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setBroken(true)}
          className={cn("size-full", item.ext === "svg" ? "object-contain p-4" : "object-cover")}
        />
      ) : item.kind === "image" ? (
        <ImageOff className="size-6 text-subtle" />
      ) : (
        <div className="flex flex-col items-center gap-1.5 text-muted">
          <FileText className="size-7" strokeWidth={1.5} />
          <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] uppercase ring-1 ring-border">{item.ext}</span>
        </div>
      )}
    </div>
  );
}
