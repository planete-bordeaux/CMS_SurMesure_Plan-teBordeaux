/**
 * Zoom de l'aperçu visuel : « Ajuster » (la page tient dans la largeur disponible, jamais au-delà de 100 %)
 * ou un niveau choisi. Seule l'échelle d'affichage change : le cadre garde la largeur de l'appareil.
 * Module sans React, testé à part.
 */

export type Zoom = "fit" | number;
export type ZoomCommand = "in" | "out" | "fit";

/** Niveaux proposés (et pas de − / +). */
export const ZOOM_LEVELS = [0.5, 0.75, 1, 1.25, 1.5] as const;
export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 1.5;

/** Échelle « Ajuster » : la largeur de l'appareil tient dans la place disponible, sans agrandir. */
export function fitScale(available: number, deviceWidth: number): number {
  return available > 0 ? Math.min(1, available / deviceWidth) : 1;
}

/** Échelle affichée pour un réglage donné. */
export function effectiveScale(zoom: Zoom, available: number, deviceWidth: number): number {
  return zoom === "fit" ? fitScale(available, deviceWidth) : zoom;
}

/** Niveau suivant (in) ou précédent (out) à partir de l'échelle affichée ; aux bornes, on y reste. */
export function stepZoom(current: number, direction: "in" | "out"): number {
  // Petite tolérance : « Ajuster » à 74,9 % passe à 75 % puis 100 %, pas deux fois 75 %.
  const eps = 0.005;
  if (direction === "in") return ZOOM_LEVELS.find((level) => level > current + eps) ?? MAX_ZOOM;
  return [...ZOOM_LEVELS].reverse().find((level) => level < current - eps) ?? MIN_ZOOM;
}

/** Applique une commande (− / + / Ajuster) au réglage courant. */
export function applyZoomCommand(command: ZoomCommand, current: number): Zoom {
  return command === "fit" ? "fit" : stepZoom(current, command);
}

/** Pourcentage affiché (« 67 % »). */
export function zoomPercent(scale: number): number {
  return Math.round(scale * 100);
}

/**
 * Raccourci de zoom (⌘/Ctrl + « + », « − », « 0 ») : clavier français ou anglais, pavé numérique.
 * Rien avec Alt (caractères spéciaux sur Mac) ; null pour toute autre touche.
 */
export function zoomShortcut(
  event: Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "altKey">,
): ZoomCommand | null {
  if (!(event.metaKey || event.ctrlKey) || event.altKey) return null;
  const { key, code } = event;
  if (key === "+" || key === "=" || code === "NumpadAdd") return "in";
  if (key === "-" || key === "_" || code === "NumpadSubtract") return "out";
  // « 0 » : sur un clavier AZERTY sans Maj, la touche donne « à » (code Digit0).
  if (key === "0" || code === "Digit0" || code === "Numpad0") return "fit";
  return null;
}

/** Réglages mémorisés, un par appareil (localStorage) : lecture tolérante. */
export function parseStoredZooms(raw: string | null): Record<string, Zoom> {
  if (!raw) return {};
  try {
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    const out: Record<string, Zoom> = {};
    for (const [device, value] of Object.entries(data as Record<string, unknown>)) {
      if (value === "fit") out[device] = "fit";
      else if (typeof value === "number" && (ZOOM_LEVELS as readonly number[]).includes(value))
        out[device] = value;
    }
    return out;
  } catch {
    return {};
  }
}

export const ZOOM_STORAGE_KEY = "triaina-preview-zoom";
