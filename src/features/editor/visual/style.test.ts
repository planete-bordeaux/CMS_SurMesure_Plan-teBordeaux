import { describe, expect, it } from "vitest";
import type { Field } from "@/lib/config/schema";
import { styleItem, styleValue } from "./style";

const plain = { required: false, readonly: false, hidden: false, label: "Champ" } as const;
const fields: Field[] = [
  {
    ...plain,
    name: "textes",
    type: "list",
    collapsed: true,
    item: {
      ...plain,
      name: "item",
      type: "object",
      collapsed: false,
      fields: [
        { ...plain, name: "texte", label: "Texte", type: "richtext", format: "html" },
        {
          ...plain,
          name: "style",
          type: "object",
          collapsed: true,
          fields: [
            { ...plain, name: "taille", label: "Taille", type: "number", min: 60, max: 200, slider: true, unit: "%" },
            { ...plain, name: "fond", label: "Fond", type: "select", options: [{ value: "marine", label: "Marine", color: "#0b1428" }] },
            { ...plain, name: "item", label: "Item", type: "string" },
          ],
        },
      ],
    },
  },
];

describe("styles réglables (data-triaina-style)", () => {
  it("une variable par réglage ; vide = retirée ; noms réservés du CMS ignorés ; poignée si « taille » a des bornes", () => {
    const values = { textes: [{ texte: "x", style: { taille: 120, fond: "", item: "pirate" } }] };
    expect(styleItem(fields, values, "textes.0.style", true)).toEqual({
      path: "textes.0.style",
      vars: { taille: "120", fond: null },
      resize: { name: "taille", min: 60, max: 200, value: 120 },
    });
    // Lecture seule : pas de poignée ; style absent : réglages d'origine (taille 100 par défaut).
    expect(styleItem(fields, { textes: [{}] }, "textes.0.style", false)).toEqual({ path: "textes.0.style", vars: { taille: null, fond: null } });
    expect(styleItem(fields, { textes: [{}] }, "textes.0.style", true)?.resize?.value).toBe(100);
  });

  it("largeur et hauteur du cadre : poignées au bord droit et au bord bas (px ou %), vide = taille affichée", () => {
    const box: Field[] = [
      {
        ...plain,
        name: "apparence",
        type: "object",
        collapsed: true,
        fields: [
          { ...plain, name: "largeur", label: "Largeur", type: "number", min: 280, max: 1100, step: 10, unit: "px", slider: true },
          { ...plain, name: "hauteur", label: "Hauteur", type: "number", min: 50, max: 300, unit: "%" },
          { ...plain, name: "marge", label: "Marge", type: "number", min: 0, max: 10 },
        ],
      },
    ];
    expect(styleItem(box, { apparence: { largeur: 640 } }, "apparence", true)).toEqual({
      path: "apparence",
      vars: { largeur: "640", hauteur: null, marge: null },
      box: [
        { name: "largeur", axis: "x", min: 280, max: 1100, step: 10, px: true, value: 640 },
        { name: "hauteur", axis: "y", min: 50, max: 300, step: 1, px: false, value: 100 },
      ],
    });
    expect(styleItem(box, {}, "apparence", true)?.box?.[0]?.value).toBeNull();
    expect(styleItem(box, {}, "apparence", false)?.box).toBeUndefined();
    expect(styleValue(box, ["apparence"], "largeur", 2000)).toBe(1100);
  });

  it("repère qui ne désigne pas un champ-objet : ignoré", () => {
    expect(styleItem(fields, {}, "textes.0.texte", true)).toBeNull();
    expect(styleItem(fields, {}, "inconnu", true)).toBeNull();
  });

  it("valeur reçue de la page : bornée par le champ, refusée si le champ n'existe pas ou n'est pas un nombre", () => {
    expect(styleValue(fields, ["textes", 0, "style"], "taille", 512.4)).toBe(200);
    expect(styleValue(fields, ["textes", 0, "style"], "taille", 10)).toBe(60);
    expect(styleValue(fields, ["textes", 0, "style"], "fond", 3)).toBeNull();
    expect(styleValue(fields, ["textes", 0, "style"], "taille", Number.NaN)).toBeNull();
    expect(styleValue(fields, ["textes", 0, "texte"], "taille", 120)).toBeNull();
  });
});
