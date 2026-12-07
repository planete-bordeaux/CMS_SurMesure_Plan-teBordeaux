"use client";

import * as React from "react";
import { FileQuestion, Minus, Plus, RotateCw, ScanEye, TimerOff, Unplug } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { Spinner } from "@/components/ui/spinner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { t, tn } from "@/lib/i18n";
import { PREVIEW_CHANNEL } from "@/lib/preview/protocol";
import type { PreviewStatus } from "./use-preview-bridge";
import {
  MAX_ZOOM,
  MIN_ZOOM,
  ZOOM_LEVELS,
  ZOOM_STORAGE_KEY,
  applyZoomCommand,
  effectiveScale,
  parseStoredZooms,
  zoomPercent,
  zoomShortcut,
  type Zoom,
  type ZoomCommand,
} from "./zoom";

export type Device = "desktop" | "tablet" | "mobile";

/** Largeur de rendu de la page pour chaque appareil (mise à l'échelle si l'espace manque). */
export const DEVICE_WIDTH: Record<Device, number> = { desktop: 1280, tablet: 820, mobile: 390 };

/**
 * Cadre de l'aperçu : la page du site est rendue à la largeur de l'appareil choisi,
 * puis réduite pour tenir dans l'espace disponible (« Ajuster », comme un aperçu Webflow ou Figma),
 * ou affichée au zoom choisi (− / + / ⌘0) : au-delà de la place, la zone défile horizontalement.
 * La mise à l'échelle (transform) ne change rien aux coordonnées dans la page : sélection, repères,
 * glisser-déposer et position libre restent en pixels de la page, quel que soit le zoom.
 */
export function PreviewCanvas({
  src,
  frameKey,
  frameRef,
  device,
  title,
  status,
  unreachable,
  zones,
  outlines,
  onToggleOutlines,
  onReload,
  onUseForm,
  opening,
  actions,
  className,
  children,
}: {
  src: string;
  frameKey: string;
  frameRef: React.RefObject<HTMLIFrameElement | null>;
  device: Device;
  title: string;
  status: PreviewStatus;
  /** Site injoignable : adresse demandée et code HTTP (0 : aucune réponse). */
  unreachable?: { address: string; code: number; source?: "config" | "settings" } | null;
  zones: number;
  outlines: boolean;
  onToggleOutlines: () => void;
  onReload: () => void;
  onUseForm: () => void;
  /** Page en cours d'ouverture après un clic sur un lien de l'aperçu. */
  opening?: string | null;
  /** Commandes supplémentaires de la barre de l'aperçu (panneau Structure). */
  actions?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}) {
  // Zone qui défile horizontalement quand le zoom dépasse la place disponible (la page défile, elle, dans le cadre).
  const scrollerRef = React.useRef<HTMLDivElement>(null);
  const [area, setArea] = React.useState({ width: 0, height: 0 });

  React.useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    // clientWidth / clientHeight : place visible, hors barre de défilement horizontale.
    const measure = () => setArea({ width: el.clientWidth, height: el.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);

  const [zoom, setZoom] = usePreviewZoom(device);
  const width = DEVICE_WIDTH[device];
  const scale = effectiveScale(zoom, area.width, width);
  const frameHeight = area.height ? area.height / scale : 800;
  // Le cadre garde toujours la largeur de l'appareil : seule l'échelle d'affichage change.
  const shownWidth = area.width
    ? zoom === "fit"
      ? Math.min(area.width, width * scale)
      : width * scale
    : null;

  const scaleRef = React.useRef(scale);
  scaleRef.current = scale;
  const command = React.useCallback(
    (next: ZoomCommand) => setZoom(applyZoomCommand(next, scaleRef.current)),
    [setZoom],
  );

  // ⌘/Ctrl + « + », « − », « 0 » dans l'éditeur (le navigateur zoome toujours ailleurs) et dans la page de l'aperçu
  // (le script d'aperçu transmet la touche, l'iframe ayant le focus).
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const next = zoomShortcut(event);
      if (!next || !inEditor(event.target)) return;
      event.preventDefault();
      command(next);
    };
    const onMessage = (event: MessageEvent) => {
      if (!frameRef.current || event.source !== frameRef.current.contentWindow) return;
      const message = event.data as { channel?: unknown; type?: unknown; action?: unknown } | null;
      if (!message || message.channel !== PREVIEW_CHANNEL || message.type !== "zoom") return;
      if (message.action === "in" || message.action === "out" || message.action === "fit")
        command(message.action);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("message", onMessage);
    };
  }, [command, frameRef]);

  // Changement de zoom : on garde au centre la même partie de la page.
  const center = React.useRef(0.5);
  React.useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollLeft = Math.max(0, center.current * el.scrollWidth - el.clientWidth / 2);
  }, [scale, device]);
  const onScroll = () => {
    const el = scrollerRef.current;
    if (el && el.scrollWidth > el.clientWidth)
      center.current = (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth;
  };

  return (
    <div
      className={cn(
        "relative flex min-h-0 flex-col bg-[color-mix(in_oklab,var(--surface-2)_70%,var(--background))]",
        className,
      )}
    >
      <div className="flex h-11 shrink-0 items-center gap-2 px-3 sm:px-4">
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted" aria-live="polite">
          <ScanEye className="size-3.5 shrink-0" />
          <span className="truncate">
            {status === "ready" ? tn("visual.zones", zones) : status === "loading" ? t("visual.loading") : ""}
          </span>
        </span>
        <div className="ml-auto flex items-center gap-1">
          {status === "ready" && actions}
          {status === "ready" && zones > 0 && (
            <Button
              size="xs"
              variant="ghost"
              onClick={onToggleOutlines}
              aria-pressed={outlines}
              className="text-muted"
            >
              {outlines ? t("visual.hideZones") : t("visual.showZones")}
            </Button>
          )}
          <ZoomControl zoom={zoom} scale={scale} onZoom={setZoom} onCommand={command} />
          <Tooltip content={t("visual.reload")}>
            <Button
              size="icon-sm"
              variant="ghost"
              onClick={onReload}
              aria-label={t("visual.reload")}
              className="text-muted"
            >
              <RotateCw />
            </Button>
          </Tooltip>
        </div>
      </div>

      <div className="relative min-h-0 flex-1 px-0 pb-0 sm:px-4 sm:pb-4">
        <div
          ref={scrollerRef}
          onScroll={onScroll}
          className="h-full scrollbar-thin overflow-x-auto overflow-y-hidden"
          data-preview-scroller
        >
          <div
            className="relative mx-auto h-full shrink-0 overflow-hidden bg-white shadow-lg ring-1 ring-border sm:rounded-lg"
            style={{ width: shownWidth ?? "100%" }}
            data-preview-scale={scale}
          >
            <iframe
              key={frameKey}
              ref={frameRef}
              src={src}
              title={title}
              // Isolement par l'en-tête CSP « sandbox allow-scripts » de chaque réponse /apercu (origine opaque,
              // ni formulaire, ni fenêtre, ni navigation du CMS). Pas d'attribut sandbox : certains navigateurs
              // intégrés (panneau de l'app Claude) refusent de charger une iframe qui le porte.
              referrerPolicy="no-referrer"
              className={cn(
                "absolute top-0 left-0 origin-top-left border-0 bg-white transition-opacity duration-300",
                status === "ready" ? "opacity-100" : "opacity-0",
              )}
              style={{ width, height: frameHeight, transform: `scale(${scale})` }}
            />
            {status === "loading" && <LoadingPage />}
            {opening && status === "ready" && (
              <div
                className="absolute inset-0 grid place-items-center bg-[color-mix(in_oklab,var(--surface)_70%,transparent)] backdrop-blur-[2px]"
                role="status"
              >
                <span className="flex items-center gap-2.5 rounded-full bg-surface px-4 py-2 text-sm shadow-md ring-1 ring-border">
                  <Spinner /> {t("visual.opening", { path: opening })}
                </span>
              </div>
            )}
            {(status === "timeout" || status === "missing" || status === "unreachable") && (
              <div
                className="absolute inset-0 grid place-items-center bg-surface p-6 text-center"
                data-preview-problem={status}
              >
                <div className="max-w-sm space-y-3">
                  <span className="mx-auto grid size-11 place-items-center rounded-full bg-surface-2 text-muted">
                    {status === "missing" ? (
                      <FileQuestion className="size-5" />
                    ) : status === "unreachable" ? (
                      <Unplug className="size-5" />
                    ) : (
                      <TimerOff className="size-5" />
                    )}
                  </span>
                  <p className="font-medium">
                    {status === "missing"
                      ? t("visual.missingTitle")
                      : status === "unreachable"
                        ? t("visual.unreachableTitle")
                        : t("visual.timeoutTitle")}
                  </p>
                  <p className="text-sm text-muted">
                    {status === "missing"
                      ? t("visual.missingText")
                      : status === "unreachable"
                        ? t(unreachable?.code ? "visual.unreachableCode" : "visual.unreachableText", {
                            address: unreachable?.address ?? "",
                            code: unreachable?.code ?? 0,
                          })
                        : t("visual.timeoutText")}
                  </p>
                  {status === "unreachable" && (
                    <p className="text-xs text-subtle">
                      {t(
                        unreachable?.source === "settings"
                          ? "visual.unreachableHelpSettings"
                          : "visual.unreachableHelpConfig",
                      )}
                    </p>
                  )}
                  <div className="flex flex-wrap justify-center gap-2 pt-1">
                    {(status === "timeout" || status === "unreachable") && (
                      <Button size="sm" onClick={onReload}>
                        <RotateCw /> {t("visual.retry")}
                      </Button>
                    )}
                    <Button size="sm" variant="primary" onClick={onUseForm}>
                      {t("visual.useForm")}
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Réglage du zoom pour l'appareil affiché, mémorisé par appareil dans ce navigateur. */
function usePreviewZoom(device: Device) {
  const [zooms, setZooms] = React.useState<Record<string, Zoom>>({});
  React.useEffect(() => {
    try {
      setZooms(parseStoredZooms(localStorage.getItem(ZOOM_STORAGE_KEY)));
    } catch {
      // Stockage indisponible (navigation privée…) : « Ajuster » partout.
    }
  }, []);
  const setZoom = React.useCallback(
    (next: Zoom) => {
      setZooms((current) => {
        const updated = { ...current, [device]: next };
        try {
          localStorage.setItem(ZOOM_STORAGE_KEY, JSON.stringify(updated));
        } catch {
          // idem
        }
        return updated;
      });
    },
    [device],
  );
  return [zooms[device] ?? "fit", setZoom] as const;
}

/**
 * Raccourci de zoom pris par l'éditeur visuel : focus dans l'éditeur (ou nulle part), pas dans une fenêtre
 * ouverte par-dessus ni dans le menu de l'application, où ⌘+ / ⌘− restent le zoom du navigateur.
 */
function inEditor(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return true;
  if (target === document.body || target === document.documentElement) return true;
  if (target.closest("[role=dialog], [role=alertdialog]")) return false;
  return target.closest("[data-visual-editor]") !== null;
}

/** Contrôle discret de la barre de l'aperçu : − / pourcentage (menu des niveaux, « Ajuster ») / +. */
function ZoomControl({
  zoom,
  scale,
  onZoom,
  onCommand,
}: {
  zoom: Zoom;
  scale: number;
  onZoom: (zoom: Zoom) => void;
  onCommand: (command: ZoomCommand) => void;
}) {
  const percent = zoomPercent(scale);
  const min = scale <= MIN_ZOOM + 0.005;
  const max = scale >= MAX_ZOOM - 0.005;
  return (
    <div role="group" aria-label={t("visual.zoom.label")} className="flex items-center" data-preview-zoom>
      <Tooltip content={t("visual.zoom.out")} shortcut="⌘−">
        <Button
          size="icon-xs"
          variant="ghost"
          onClick={() => onCommand("out")}
          disabled={min}
          aria-label={t("visual.zoom.out")}
          className="text-muted max-sm:hidden"
        >
          <Minus />
        </Button>
      </Tooltip>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="xs"
            variant="ghost"
            className="min-w-12 justify-center text-muted tabular-nums"
            aria-label={t(zoom === "fit" ? "visual.zoom.currentFit" : "visual.zoom.current", { percent })}
          >
            {t("visual.zoom.percent", { percent })}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          <DropdownMenuRadioGroup
            value={zoom === "fit" ? "fit" : String(zoom)}
            onValueChange={(value) => onZoom(value === "fit" ? "fit" : Number(value))}
          >
            <DropdownMenuRadioItem value="fit">
              {t("visual.zoom.fit")}
              <DropdownMenuShortcut>⌘0</DropdownMenuShortcut>
            </DropdownMenuRadioItem>
            <DropdownMenuSeparator />
            {ZOOM_LEVELS.map((level) => (
              <DropdownMenuRadioItem key={level} value={String(level)}>
                {t("visual.zoom.percent", { percent: zoomPercent(level) })}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <Tooltip content={t("visual.zoom.in")} shortcut="⌘+">
        <Button
          size="icon-xs"
          variant="ghost"
          onClick={() => onCommand("in")}
          disabled={max}
          aria-label={t("visual.zoom.in")}
          className="text-muted max-sm:hidden"
        >
          <Plus />
        </Button>
      </Tooltip>
    </div>
  );
}

/** Squelette pendant le chargement de la page. */
function LoadingPage() {
  return (
    <div className="absolute inset-0 animate-pulse space-y-5 bg-surface p-6" aria-hidden>
      <div className="flex items-center justify-between">
        <div className="h-4 w-24 rounded bg-surface-3" />
        <div className="flex gap-3">
          <div className="h-3 w-14 rounded bg-surface-3" />
          <div className="h-3 w-14 rounded bg-surface-3" />
          <div className="h-3 w-14 rounded bg-surface-3" />
        </div>
      </div>
      <div className="h-[38%] rounded-lg bg-surface-3" />
      <div className="mx-auto h-5 w-2/5 rounded bg-surface-3" />
      <div className="mx-auto h-3 w-3/5 rounded bg-surface-2" />
      <div className="mx-auto h-3 w-1/2 rounded bg-surface-2" />
      <div className="grid grid-cols-3 gap-4 pt-2">
        <div className="aspect-[4/3] rounded-lg bg-surface-3" />
        <div className="aspect-[4/3] rounded-lg bg-surface-3" />
        <div className="aspect-[4/3] rounded-lg bg-surface-3" />
      </div>
    </div>
  );
}
