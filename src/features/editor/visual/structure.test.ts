import { describe, expect, it } from "vitest";
import type { Field } from "@/lib/config/schema";
import { computeOperations } from "@/lib/content/values";
import { editableLists, parseItemPath, planItem } from "./structure";

const base = { required: false, readonly: false, hidden: false } as const;
const str = (name: string): Field => ({ ...base, name, label: name, type: "string" });
const obj = (name: string, fields: Field[]): Field => ({ ...base, name, label: name, type: "object", collapsed: false, fields });
const list = (name: string, item: Field): Field => ({ ...base, name, label: name, type: "list", collapsed: true, item });
const boutons = () => list("boutons", obj("item", [str("texte"), str("lien"), str("style")]));

const FIELDS: Field[] = [
  list("sections", str("item")),
  obj("intro", [str("titre"), boutons()]),
  obj("grill", [str("titre"), boutons()]),
  list("photos", obj("item", [str("image"), str("alt")])),
];
const VALUES = {
  sections: ["hero", "intro", "grill"],
  intro: { titre: "Bienvenue", boutons: [{ texte: "Réserver", lien: "/#reserver", style: "plein" }] },
  grill: {
    titre: "La carte",
    boutons: [
      { texte: "Voir la carte", lien: "/carte", style: "clair", __key: "k1" },
      { texte: "Télécharger", lien: "/carte.pdf", style: "contour-clair" },
    ],
  },
  photos: [{ image: "/a.webp" }, { image: "/b.webp" }, { image: "/c.webp" }],
};
const label = () => "Élément";

describe("structure : éléments de liste depuis l'aperçu", () => {
  it("liste les listes modifiables et leur forme ; une liste de textes simples ne se duplique pas", () => {
    const lists = editableLists(FIELDS, VALUES);
    expect(Object.keys(lists).sort()).toEqual(["grill.boutons", "intro.boutons", "photos", "sections"]);
    expect(lists["grill.boutons"]!.shape).toBe(lists["intro.boutons"]!.shape);
    expect(lists.sections!.dup).toBe(false);
    expect(parseItemPath("grill.boutons.1")).toEqual(["grill", "boutons", 1]);
  });

  it("dupliquer : copie à l'identique (style compris) juste après, sans clés internes ; annuler la retire", () => {
    const plan = planItem(FIELDS, VALUES, { action: "duplicate", item: "grill.boutons.0" }, label)!;
    expect(plan.changes[0]!.value).toEqual([VALUES.grill.boutons[0], { texte: "Voir la carte", lien: "/carte", style: "clair" }, VALUES.grill.boutons[1]]);
    expect(plan.op).toEqual({ op: "duplicate", source: "grill.boutons.0", list: "grill.boutons", index: 1 });
    expect(plan.undo.op).toEqual({ op: "remove", item: "grill.boutons.1" });
    expect(planItem(FIELDS, VALUES, { action: "duplicate", item: "sections.1" }, label)).toBeNull();
  });

  it("dupliquer : la copie garde les champs cachés et les clés inconnues de l'original à l'enregistrement", () => {
    const blocs = list("blocs", obj("item", [str("texte"), { ...str("modele"), hidden: true, readonly: true }]));
    const data = { blocs: [{ texte: "Un", modele: "m1", inconnu: 7 }, { texte: "Deux", modele: "m2" }] };
    // Valeurs du formulaire : champs visibles + index d'origine (projectField) + clés React (withKeys).
    const form = { blocs: [{ texte: "Un", __origin: 0, __key: "a" }, { texte: "Deux", __origin: 1, __key: "b" }] };
    const plan = planItem([blocs], form, { action: "duplicate", item: "blocs.0" }, label)!;
    const copy = (plan.changes[0]!.value as Record<string, unknown>[])[1]!;
    expect(copy.__key).toBeUndefined();
    copy.texte = "Un bis";
    const ops = computeOperations(data, { blocs: plan.changes[0]!.value }, [blocs]);
    expect(ops).toEqual([
      {
        path: ["blocs"],
        value: [
          { texte: "Un", modele: "m1", inconnu: 7 },
          { texte: "Un bis", modele: "m1", inconnu: 7 },
          { texte: "Deux", modele: "m2" },
        ],
      },
    ]);
  });

  it("déplacer dans une liste (photos, ordre des sections) et l'annuler", () => {
    const plan = planItem(FIELDS, VALUES, { action: "move", item: "photos.0", list: "photos", index: 3 }, label)!;
    expect(plan.changes[0]!.value).toEqual([{ image: "/b.webp" }, { image: "/c.webp" }, { image: "/a.webp" }]);
    expect(plan.op).toEqual({ op: "move", item: "photos.0", list: "photos", index: 2 });
    expect(plan.undo.op).toEqual({ op: "move", item: "photos.2", list: "photos", index: 0 });
    const sections = planItem(FIELDS, VALUES, { action: "move", item: "sections.2", list: "sections", index: 0 }, label)!;
    expect(sections.changes[0]!.value).toEqual(["grill", "hero", "intro"]);
    // Même place : rien.
    expect(planItem(FIELDS, VALUES, { action: "move", item: "photos.1", list: "photos", index: 2 }, label)).toBeNull();
  });

  it("déplacer un bouton vers une autre section (même forme) ; jamais vers une liste de forme différente", () => {
    const plan = planItem(FIELDS, VALUES, { action: "move", item: "grill.boutons.1", list: "intro.boutons", index: 0 }, label)!;
    expect(plan.changes).toEqual([
      { path: ["grill", "boutons"], value: [VALUES.grill.boutons[0]] },
      { path: ["intro", "boutons"], value: [VALUES.grill.boutons[1], VALUES.intro.boutons[0]] },
    ]);
    expect(plan.undo.op).toEqual({ op: "move", item: "intro.boutons.0", list: "grill.boutons", index: 1 });
    expect(planItem(FIELDS, VALUES, { action: "move", item: "grill.boutons.1", list: "photos", index: 0 }, label)).toBeNull();
  });

  it("supprimer, puis restaurer", () => {
    const plan = planItem(FIELDS, VALUES, { action: "remove", item: "photos.1" }, label)!;
    expect(plan.changes[0]!.value).toEqual([{ image: "/a.webp" }, { image: "/c.webp" }]);
    expect(plan.undo).toEqual({ changes: [{ path: ["photos"], value: VALUES.photos }], op: { op: "restore", item: "photos.1" } });
    expect(planItem(FIELDS, VALUES, { action: "remove", item: "photos.9" }, label)).toBeNull();
  });
});
