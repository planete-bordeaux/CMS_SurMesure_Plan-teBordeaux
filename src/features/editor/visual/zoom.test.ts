import { describe, expect, it } from "vitest";
import {
  applyZoomCommand,
  effectiveScale,
  fitScale,
  parseStoredZooms,
  stepZoom,
  zoomPercent,
  zoomShortcut,
} from "./zoom";

const key = (
  key: string,
  extra: Partial<{ code: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean }> = {},
) => ({
  key,
  code: "",
  metaKey: true,
  ctrlKey: false,
  altKey: false,
  ...extra,
});

describe("zoom de l'aperçu", () => {
  it("Ajuster : la largeur de l'appareil tient dans la place, jamais au-delà de 100 %", () => {
    expect(fitScale(640, 1280)).toBe(0.5);
    expect(fitScale(1600, 1280)).toBe(1);
    expect(fitScale(0, 1280)).toBe(1);
    expect(effectiveScale("fit", 960, 1280)).toBe(0.75);
    // Niveau manuel : indépendant de la place disponible (l'aperçu défile alors horizontalement).
    expect(effectiveScale(1.25, 960, 1280)).toBe(1.25);
  });

  it("− / + passent au niveau voisin de l'échelle affichée, bornés", () => {
    expect(stepZoom(0.67, "in")).toBe(0.75);
    expect(stepZoom(0.67, "out")).toBe(0.5);
    expect(stepZoom(0.75, "in")).toBe(1);
    expect(stepZoom(0.749, "in")).toBe(1);
    expect(stepZoom(1, "out")).toBe(0.75);
    expect(stepZoom(1.5, "in")).toBe(1.5);
    expect(stepZoom(0.5, "out")).toBe(0.5);
    expect(stepZoom(0.3, "out")).toBe(0.5);
    expect(applyZoomCommand("fit", 1.25)).toBe("fit");
    expect(applyZoomCommand("in", 1)).toBe(1.25);
    expect(zoomPercent(0.6719)).toBe(67);
  });

  it("raccourcis ⌘/Ctrl + « + », « − », « 0 », claviers français et anglais", () => {
    expect(zoomShortcut(key("="))).toBe("in");
    expect(zoomShortcut(key("+"))).toBe("in");
    expect(zoomShortcut(key("x", { code: "NumpadAdd" }))).toBe("in");
    expect(zoomShortcut(key("-"))).toBe("out");
    expect(zoomShortcut(key("-", { metaKey: false, ctrlKey: true }))).toBe("out");
    expect(zoomShortcut(key("0"))).toBe("fit");
    expect(zoomShortcut(key("à", { code: "Digit0" }))).toBe("fit");
    // Sans ⌘/Ctrl, avec Alt, ou une autre touche : pas un raccourci de zoom (⌘Z, ⌘S, ⌘C, ⌘V restent libres).
    expect(zoomShortcut(key("=", { metaKey: false }))).toBeNull();
    expect(zoomShortcut(key("-", { altKey: true }))).toBeNull();
    for (const k of ["z", "s", "c", "v", "y", "d"]) expect(zoomShortcut(key(k))).toBeNull();
  });

  it("réglages mémorisés par appareil : valeurs inconnues ignorées", () => {
    expect(parseStoredZooms(JSON.stringify({ desktop: 0.75, tablet: "fit", mobile: 3, autre: "x" }))).toEqual(
      { desktop: 0.75, tablet: "fit" },
    );
    expect(parseStoredZooms("pas du json")).toEqual({});
    expect(parseStoredZooms("[1]")).toEqual({});
    expect(parseStoredZooms(null)).toEqual({});
  });
});
