import { describe, expect, it } from "vitest";
import { adoptInheritedLists, setIn } from "./form-state";

describe("setIn", () => {
  it("crée une liste (et non un objet { 0: … }) quand le chemin passe par un index absent", () => {
    const out = setIn({}, ["hiver", "photos", 0, "decalage"], { x: 10, y: 0 });
    expect(Array.isArray((out as { hiver: { photos: unknown } }).hiver.photos)).toBe(true);
  });
});

describe("adoptInheritedLists", () => {
  // Constaté sur un site à saisons : déplacer une photo en version Hiver écrivait `photos: { 0: { decalage } }`,
  // refusé à l'enregistrement (« expected array, received object ») et qui aurait vidé les autres photos.
  const tree = {
    carte: { photos: [{ image: "/a.webp" }, { image: "/b.webp" }] },
    hiver: { carte: { titre: "Menu d'hiver" } },
  };
  const shown = () => ({ carte: { titre: "Menu d'hiver", photos: [{ image: "/a.webp" }, { image: "/b.webp" }] } });

  it("recopie la liste héritée dans la couche avant d'écrire dans un de ses éléments", () => {
    const adopted = adoptInheritedLists(tree, ["hiver"], ["carte", "photos", 0, "decalage"], shown);
    const written = setIn(adopted, ["hiver", "carte", "photos", 0, "decalage"], { x: -72, y: -54 });
    expect(written.hiver).toEqual({
      carte: { titre: "Menu d'hiver", photos: [{ image: "/a.webp", decalage: { x: -72, y: -54 } }, { image: "/b.webp" }] },
    });
    // Le contenu commun ne bouge pas.
    expect(written.carte).toEqual(tree.carte);
  });

  it("ne touche à rien si la liste appartient déjà à la couche", () => {
    const own = { ...tree, hiver: { carte: { photos: [{ image: "/c.webp" }] } } };
    expect(adoptInheritedLists(own, ["hiver"], ["carte", "photos", 0, "decalage"], shown)).toBe(own);
  });

  it("recopie aussi une liste englobante (élément d'une liste dans une liste)", () => {
    const nested = { blocs: [{ boutons: [{ texte: "A" }, { texte: "B" }] }] };
    const out = adoptInheritedLists(nested, ["ete"], ["blocs", 0, "boutons", 1, "texte"], () => nested);
    expect((out as { ete: unknown }).ete).toEqual({ blocs: [{ boutons: [{ texte: "A" }, { texte: "B" }] }] });
  });
});
