import { describe, expect, it } from "vitest";
import type { Field } from "@/lib/config/schema";
import { blockOf, copyAt, planPaste, shapeOf } from "./clipboard";

const base = { required: false, readonly: false, hidden: false } as const;
const str = (name: string): Field => ({ ...base, name, label: name, type: "string" });
const obj = (name: string, fields: Field[]): Field => ({ ...base, name, label: name, type: "object", collapsed: false, fields });
const list = (name: string, item: Field): Field => ({ ...base, name, label: name, type: "list", collapsed: true, item });
const bouton = (name: string) => obj(name, [str("texte"), str("lien")]);

const FIELDS: Field[] = [
  obj("hero", [str("titre"), bouton("bouton")]),
  list("boutons", obj("item", [str("id"), str("texte"), str("lien")])),
  list("autres", obj("item", [str("id"), str("texte"), str("lien")])),
  bouton("cta"),
  list("cartes", obj("item", [str("titre"), str("image")])),
];
const VALUES = {
  hero: { titre: "Beef Lodge", bouton: { texte: "Réserver", lien: "https://thefork.fr" } },
  boutons: [
    { id: "carte", texte: "Voir la carte", lien: "/carte.pdf", __key: "k1", __origin: 0 },
    { id: "galerie", texte: "Galerie", lien: "/galerie" },
  ],
  autres: [],
  cta: { texte: "Nous écrire", lien: "mailto:x@y.fr" },
  cartes: [{ titre: "Côte de bœuf", image: "/a.webp" }],
};

describe("copier-coller de l'aperçu", () => {
  it("repère le bloc d'un champ : élément de liste, objet, ou valeur", () => {
    expect(blockOf(FIELDS, ["boutons", 1, "texte"])).toMatchObject({ kind: "item", path: ["boutons", 1] });
    expect(blockOf(FIELDS, ["hero", "bouton", "lien"])).toMatchObject({ kind: "object", path: ["hero", "bouton"] });
    expect(blockOf(FIELDS, ["hero", "titre"])).toMatchObject({ kind: "object", path: ["hero"] });
    expect(shapeOf(FIELDS[3]!)).toBe(shapeOf((FIELDS[0] as Extract<Field, { type: "object" }>).fields[1]!));
  });

  it("un bouton d'une liste se duplique juste après, sans les clés internes, avec un repère neuf", () => {
    const clip = copyAt(FIELDS, VALUES, ["boutons", 0, "texte"], "Voir la carte")!;
    expect(clip.value).toEqual({ id: "carte", texte: "Voir la carte", lien: "/carte.pdf" });
    const plan = planPaste(FIELDS, VALUES, ["boutons", 1, "lien"], clip)!;
    expect(plan).toMatchObject({ action: "insert", list: ["boutons"], index: 2, select: ["boutons", 2] });
    expect((plan.value as unknown[])[2]).toEqual({ id: "carte-copie", texte: "Voir la carte", lien: "/carte.pdf" });
  });

  it("se colle dans une autre liste de même forme (y compris vide), jamais dans une liste différente", () => {
    const clip = copyAt(FIELDS, VALUES, ["boutons", 1, "texte"], "Galerie")!;
    expect(planPaste(FIELDS, VALUES, ["autres"], clip)).toMatchObject({ action: "insert", list: ["autres"], index: 0 });
    expect(planPaste(FIELDS, VALUES, ["cartes", 0, "titre"], clip)).toBeNull();
  });

  it("un bloc (bouton) remplace un bloc de même forme ailleurs, même sélectionné par un de ses textes", () => {
    const clip = copyAt(FIELDS, VALUES, ["hero", "bouton", "texte"], "Réserver")!;
    expect(clip.kind).toBe("object");
    expect(planPaste(FIELDS, VALUES, ["cta", "texte"], clip)).toEqual({
      action: "replace",
      path: ["cta"],
      value: { texte: "Réserver", lien: "https://thefork.fr" },
      select: ["cta", "texte"],
    });
    expect(planPaste(FIELDS, VALUES, ["cartes", 0, "titre"], clip)).toBeNull();
  });
});
