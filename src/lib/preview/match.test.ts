import { describe, expect, it } from "vitest";
import type { Field } from "@/lib/config/schema";
import { collectTargets, imageKey, matchOutline, parseMarker, textKey } from "./match";
import type { OutlineNode } from "./protocol";

const base = { required: false, readonly: false, hidden: false } as const;
const string = (name: string, extra: Partial<Field> = {}) => ({ ...base, name, label: name, type: "string", ...extra }) as Field;
const rich = (name: string) => ({ ...base, name, label: name, type: "richtext", format: "html" }) as Field;
const image = (name: string) => ({ ...base, name, label: name, type: "image" }) as Field;
const list = (name: string, fields: Field[]) =>
  ({ ...base, name, label: name, type: "list", collapsed: true, item: { ...base, name: "item", label: "item", type: "object", collapsed: false, fields } }) as Field;

/** Nœud de description de page : position, fin, balise et options. */
const node = (i: number, tag: string, extra: Partial<OutlineNode> = {}): OutlineNode => ({ i, end: i, tag, ...extra });
const bound = (result: ReturnType<typeof matchOutline>) => Object.fromEntries(result.bindings.map((b) => [`${b.path.join(".")}${b.attr ? `@${b.attr}` : ""}`, b.el]));

describe("clés de comparaison", () => {
  it("ignore balises, espaces et entités comme textContent", () => {
    expect(textKey("HOTEL VERNET<br><em>5 étoiles</em>", true)).toBe("HOTELVERNET5étoiles");
    expect(textKey("Terms &amp; conditions&nbsp;!", true)).toBe("Terms&conditions!");
    expect(textKey("L&#x27;Hôtel", true)).toBe("L'Hôtel");
    expect(textKey("Café  du lac", false)).toBe("Cafédulac");
  });

  it("ramène une image à son chemin public", () => {
    expect(imageKey("/apercu/abc/assets/x%20y.jpg?v=2", "/apercu/abc")).toBe("img:/assets/x y.jpg");
    expect(imageKey("https://www.site.fr/assets/x.jpg")).toBe("img:/assets/x.jpg");
    expect(imageKey("")).toBe("");
  });
});

describe("collectTargets", () => {
  it("liste les champs modifiables en suites ordonnées, sans les champs cachés ou en lecture seule", () => {
    const fields = [string("page", { readonly: true }), string("titre"), list("textes", [string("id", { hidden: true }), rich("texte")])];
    const targets = collectTargets(fields, { page: "Accueil", titre: "Bienvenue", textes: [{ id: "a", texte: "Un" }, { id: "b", texte: "" }] });
    expect(targets.map((t) => [t.path.join("."), t.seq, t.order, t.blank])).toEqual([
      ["titre", null, 0, false],
      ["textes.0.texte", "textes", 0, false],
      ["textes.1.texte", "textes", 1, true],
    ]);
  });

  it("rattache le texte alternatif à l'image voisine", () => {
    const targets = collectTargets([list("images", [image("image"), string("alt")])], { images: [{ image: "/a.jpg", alt: "A" }] });
    expect(targets).toHaveLength(1);
    expect(targets[0]).toMatchObject({ kind: "image", altPath: ["images", 0, "alt"] });
  });
});

describe("matchOutline", () => {
  const fields = [list("textes", [rich("texte")])];

  it("relie un repère saisonnier (« ete.hero.image@src ») au champ du contenu commun", () => {
    const values = { hero: { image: "/a.jpg", titre: "Le lac" } };
    const heroFields = [{ ...base, name: "hero", label: "hero", type: "object", collapsed: false, fields: [image("image"), string("titre")] } as Field];
    const nodes = [node(1, "img", { marker: "ete.hero.image@src" }), node(2, "h1", { marker: "ete.hero.titre" })];
    const result = matchOutline(nodes, collectTargets(heroFields, values), { values, seasonIds: ["hiver", "ete"] });
    expect(bound(result)).toMatchObject({ "hero.image": 1, "hero.titre": 2 });
    // Sans saisons déclarées, le préfixe n'est pas un champ : rien n'est relié par repère.
    expect(bound(matchOutline([node(1, "img", { marker: "ete.hero.image@src" })], collectTargets(heroFields, values), { values }))).not.toHaveProperty("hero.image", 1);
  });

  it("place les valeurs uniques, puis les répétées dans l'ordre de la page", () => {
    const values = { textes: [{ texte: "Titre" }, { texte: "Réserver" }, { texte: "Suite" }, { texte: "Réserver" }] };
    const nodes = [
      node(1, "a", { key: "Réserver", block: true }), // menu du site : hors de la suite
      node(2, "h2", { key: "Titre", block: true }),
      node(3, "a", { key: "Réserver", block: true }),
      node(4, "h2", { key: "Suite", block: true }),
      node(5, "a", { key: "Réserver", block: true }),
    ];
    const result = matchOutline(nodes, collectTargets(fields, values), { values });
    expect(bound(result)).toEqual({ "textes.0.texte": 2, "textes.1.texte": 3, "textes.2.texte": 4, "textes.3.texte": 5 });
    expect(result.unmatched).toEqual([]);
  });

  it("place les champs vides sur les blocs situés entre deux voisins, si le compte est exact", () => {
    const values = { textes: [{ texte: "Titre" }, { texte: "" }, { texte: "" }, { texte: "Fin" }] };
    const nodes = [node(1, "h2", { key: "Titre", block: true }), node(2, "p", { key: "Loremipsum", block: true }), node(3, "p", { key: "Dolorsit", block: true }), node(4, "h2", { key: "Fin", block: true })];
    expect(bound(matchOutline(nodes, collectTargets(fields, values), { values }))).toMatchObject({ "textes.1.texte": 2, "textes.2.texte": 3 });
  });

  it("ne devine rien si le nombre de blocs ne correspond pas", () => {
    const values = { textes: [{ texte: "Titre" }, { texte: "" }, { texte: "Fin" }] };
    const nodes = [node(1, "h2", { key: "Titre", block: true }), node(2, "p", { key: "A", block: true }), node(3, "p", { key: "B", block: true }), node(4, "h2", { key: "Fin", block: true })];
    const result = matchOutline(nodes, collectTargets(fields, values), { values });
    expect(result.unmatched.map((p) => p.join("."))).toEqual(["textes.1.texte"]);
  });

  it("borne les champs vides de fin de liste par le bloc parent (jamais le pied de page)", () => {
    const values = { textes: [{ texte: "Titre" }, { texte: "" }, { texte: "" }] };
    const nodes = [
      node(1, "div", { end: 4, key: "TitreLoremDolor" }),
      node(2, "h1", { key: "Titre", block: true, ps: 1, pe: 4 }),
      node(3, "p", { key: "Lorem", block: true, ps: 1, pe: 4 }),
      node(4, "p", { key: "Dolor", block: true, ps: 1, pe: 4 }),
      node(5, "p", { key: "Piedpage", block: true }),
    ];
    expect(bound(matchOutline(nodes, collectTargets(fields, values), { values }))).toMatchObject({ "textes.1.texte": 3, "textes.2.texte": 4 });
  });

  it("écarte les cellules de tableau si c'est ce qui fait tomber le compte juste", () => {
    const values = { textes: [{ texte: "Titre" }, { texte: "" }, { texte: "" }, { texte: "Fin" }] };
    const nodes = [
      node(1, "h1", { key: "Titre", block: true }),
      node(2, "p", { key: "A", block: true }),
      node(3, "td", { key: "Cellule", block: true }),
      node(4, "p", { key: "B", block: true }),
      node(5, "h2", { key: "Fin", block: true }),
    ];
    expect(bound(matchOutline(nodes, collectTargets(fields, values), { values }))).toMatchObject({ "textes.1.texte": 2, "textes.2.texte": 4 });
  });

  it("prend l'élément le plus profond qui porte le texte", () => {
    const values = { titre: "Réserver" };
    const nodes = [node(1, "a", { end: 2, key: "Réserver" }), node(2, "span", { key: "Réserver", block: true })];
    expect(bound(matchOutline(nodes, collectTargets([string("titre")], values), { values }))).toEqual({ titre: 2 });
  });

  it("relie une image et son texte alternatif (attribut alt)", () => {
    const values = { images: [{ image: "/assets/a.jpg", alt: "Vue" }] };
    const nodes = [node(1, "img", { imgs: ["/apercu/t/assets/a.jpg"] })];
    const result = matchOutline(nodes, collectTargets([list("images", [image("image"), string("alt")])], values), { values, prefix: "/apercu/t" });
    expect(result.bindings).toEqual([
      { el: 1, path: ["images", 0, "image"], mode: "src" },
      { el: 1, path: ["images", 0, "alt"], mode: "attr", attr: "alt" },
    ]);
  });

  it("relie un texte indicatif de formulaire à l'attribut placeholder", () => {
    const values = { textes: [{ texte: "Nom" }, { texte: "Votre nom" }] };
    const nodes = [node(1, "label", { key: "Nom", block: true }), node(2, "input", { ph: "Votrenom" })];
    const result = matchOutline(nodes, collectTargets(fields, values), { values });
    expect(result.bindings).toContainEqual({ el: 2, path: ["textes", 1, "texte"], mode: "attr", attr: "placeholder" });
  });

  it("donne la priorité aux repères explicites du site", () => {
    const values = { textes: [{ id: "intro", texte: "Bonjour" }] };
    const withId = [list("textes", [string("id", { hidden: true }), rich("texte")])];
    const nodes = [node(1, "p", { key: "Bonjour", block: true }), node(2, "h1", { key: "Autre", marker: "textes[id=intro].texte" })];
    expect(bound(matchOutline(nodes, collectTargets(withId, values), { values }))).toEqual({ "textes.0.texte": 2 });
  });
});

describe("parseMarker", () => {
  const values = { textes: [{ id: "a.b" }, { id: "intro.titre" }], hero: { image: "/x.jpg" } };
  it("résout les sélecteurs de liste, les index et l'attribut", () => {
    expect(parseMarker("textes[id=intro.titre].texte", values)).toEqual([{ path: ["textes", 1, "texte"], attr: undefined }]);
    expect(parseMarker("textes.0.texte hero.image@src", values)).toEqual([
      { path: ["textes", 0, "texte"], attr: undefined },
      { path: ["hero", "image"], attr: "src" },
    ]);
  });
  it("ignore un sélecteur introuvable", () => {
    expect(parseMarker("textes[id=inconnu].texte", values)).toEqual([]);
  });
});
