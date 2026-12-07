"use client";

import * as React from "react";
import { ImageIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";

/**
 * Aperçus « comme dans Google » et « comme sur les réseaux sociaux ».
 * Google tronque au pixel, pas au caractère : on mesure le texte dans la police
 * que Google utilise (Arial) pour couper au même endroit.
 */

export const SERP_LIMITS = {
  desktop: { title: 580, description: 920 },
  mobile: { title: 500, description: 680 },
};

let measureCanvas: HTMLCanvasElement | null = null;

function measure(text: string, font: string): number {
  if (typeof document === "undefined") return text.length * 8;
  measureCanvas ??= document.createElement("canvas");
  const ctx = measureCanvas.getContext("2d");
  if (!ctx) return text.length * 8;
  ctx.font = font;
  return ctx.measureText(text).width;
}

/** Coupe le texte au dernier mot qui tient dans `maxWidth` pixels, puis ajoute « … ». */
export function truncateToWidth(text: string, maxWidth: number, font: string): { text: string; truncated: boolean } {
  const clean = text.replace(/\s+/g, " ").trim();
  if (measure(clean, font) <= maxWidth) return { text: clean, truncated: false };
  const words = clean.split(" ");
  let out = "";
  for (const word of words) {
    const candidate = out ? `${out} ${word}` : word;
    if (measure(`${candidate} …`, font) > maxWidth) break;
    out = candidate;
  }
  return { text: `${out.replace(/[\s,;:.–-]+$/, "")} …`, truncated: true };
}

function useMounted() {
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  return mounted;
}

function prettyUrl(url: string) {
  try {
    const u = new URL(url);
    const segments = u.pathname.split("/").filter(Boolean);
    return { host: u.hostname.replace(/^www\./, ""), origin: u.origin, crumbs: segments };
  } catch {
    return { host: url, origin: url, crumbs: [] as string[] };
  }
}

export function GooglePreview({
  title,
  description,
  url,
  siteName,
  device = "desktop",
  className,
}: {
  title: string;
  description: string;
  url: string;
  siteName?: string;
  device?: "desktop" | "mobile";
  className?: string;
}) {
  const mounted = useMounted();
  const limits = SERP_LIMITS[device];
  const titleFont = device === "desktop" ? "20px Arial" : "18px Arial";
  const shownTitle = mounted ? truncateToWidth(title || "", limits.title, titleFont) : { text: title, truncated: false };
  const shownDescription = mounted
    ? truncateToWidth(description || "", limits.description, "14px Arial")
    : { text: description, truncated: false };
  const { host, origin, crumbs } = prettyUrl(url);

  return (
    <div
      className={cn(
        "rounded-lg border border-border bg-[light-dark(#fff,#1f1f1f)] p-4 font-[Arial,sans-serif] shadow-xs",
        className,
      )}
      aria-label="Aperçu Google"
    >
      <div className="flex items-center gap-3">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[light-dark(#f1f3f4,#303134)] text-[11px] font-bold text-[light-dark(#4d5156,#bdc1c6)]">
          {(siteName || host).slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0 leading-tight">
          <div className="truncate text-[14px] text-[light-dark(#202124,#dadce0)]">{siteName || host}</div>
          <div className="truncate text-[12px] text-[light-dark(#4d5156,#bdc1c6)]">
            {origin}
            {crumbs.length > 0 && <span> › {crumbs.join(" › ")}</span>}
          </div>
        </div>
      </div>
      <div
        className={cn(
          "mt-2 leading-[1.3] text-[light-dark(#1a0dab,#99c3ff)]",
          device === "desktop" ? "text-[20px]" : "text-[18px]",
          !title && "text-subtle italic",
        )}
      >
        {shownTitle.text || "Titre de la page"}
      </div>
      <p
        className={cn(
          "mt-1 text-[14px] leading-[1.58] text-[light-dark(#4d5156,#bdc1c6)]",
          !description && "text-subtle italic",
        )}
      >
        {shownDescription.text || "La meta description apparaîtra ici."}
      </p>
      {(shownTitle.truncated || shownDescription.truncated) && (
        <p className="mt-3 border-t border-border pt-2 font-sans text-xs text-warning">
          {shownTitle.truncated ? "Le titre est coupé par Google." : "La description est coupée par Google."}
        </p>
      )}
    </div>
  );
}

export function SocialPreview({
  title,
  description,
  url,
  image,
  className,
}: {
  title: string;
  description: string;
  url: string;
  image?: string | null;
  className?: string;
}) {
  const { host } = prettyUrl(url);
  return (
    <div
      className={cn("overflow-hidden rounded-lg border border-border bg-surface shadow-xs", className)}
      aria-label="Aperçu de partage"
    >
      <div className="relative aspect-[1.91/1] bg-surface-2">
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={image} alt="" className="absolute inset-0 size-full object-cover" />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-subtle">
            <ImageIcon className="size-6" />
            <span className="text-xs">{t("fields.noImage")}</span>
          </div>
        )}
      </div>
      <div className="flex flex-col gap-0.5 border-t border-border bg-surface-2/60 px-3.5 py-2.5">
        <span className="truncate text-[11px] tracking-wide text-muted uppercase">{host}</span>
        <span className="line-clamp-2 text-sm leading-snug font-semibold">{title || "Titre de partage"}</span>
        <span className="line-clamp-1 text-xs text-muted">{description}</span>
      </div>
    </div>
  );
}
