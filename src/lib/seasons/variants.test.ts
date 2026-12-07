import { describe, expect, it } from "vitest";
import { applyHidden, availableSeasons, countLeaves, indexablePaths, inheritedFrom, isEmptyValue, mergeInherit, resolveContent, seasonalPage, seasonalPath } from "./variants";

const IDS = ["hiver", "ete"];

const restaurant = {
  titre: "Le Restaurant",
  hero: { image: "/a.webp", accroche: "Cuisine de saison" },
  horaires: [{ service: "Dîner", horaire: "19 h – 22 h" }],
  carte_hiver: { titre: "Carte d'hiver", plats: ["Soupe"] },
  ete: {
    hero: { image: "/terrasse.webp", accroche: "" },
    horaires: [{ service: "Déjeuner", horaire: "12 h" }, { service: "Dîner", horaire: "19 h – 22 h 30" }],
    carte_hiver: { hidden: true },
    independent: true,
  },
};

describe("vide et héritage", () => {
  it("définit « vide » comme dans la spécification", () => {
    for (const empty of [undefined, null, "", [], {}, { a: "", b: { c: [] } }]) expect(isEmptyValue(empty)).toBe(true);
    for (const full of [0, false, "x", [0], { a: 0 }, { a: false }]) expect(isEmptyValue(full)).toBe(false);
  });

  it("un champ vide hérite, les objets fusionnent, une liste renseignée remplace", () => {
    expect(mergeInherit({ a: 1, b: { c: 2, d: 3 }, l: [1, 2] }, { a: "", b: { c: 9, d: null }, l: [7] })).toEqual({ a: 1, b: { c: 9, d: 3 }, l: [7] });
    expect(mergeInherit({ l: [1, 2] }, { l: [] })).toEqual({ l: [1, 2] });
    expect(mergeInherit({ ok: true }, { ok: false })).toEqual({ ok: false });
  });
});

describe("resolveContent", () => {
  it("résout une saison : surcharge, héritage, section masquée, clés de méta retirées", () => {
    const { data, independent, season } = resolveContent(restaurant, { season: "ete", seasonIds: IDS });
    expect(season).toBe("ete");
    expect(independent).toBe(true);
    expect(data).toEqual({
      titre: "Le Restaurant",
      hero: { image: "/terrasse.webp", accroche: "Cuisine de saison" },
      horaires: [{ service: "Déjeuner", horaire: "12 h" }, { service: "Dîner", horaire: "19 h – 22 h 30" }],
    });
  });

  it("sans saison, ou pour une saison sans variante, le contenu commun s'applique", () => {
    const common = resolveContent(restaurant, { season: null, seasonIds: IDS }).data;
    expect(common.carte_hiver).toEqual({ titre: "Carte d'hiver", plats: ["Soupe"] });
    expect(common).not.toHaveProperty("ete");
    expect(resolveContent(restaurant, { season: "hiver", seasonIds: IDS }).data).toEqual(common);
  });

  it("retire des champs avec hiddenFields", () => {
    const doc = { cta: { texte: "Réserver", lien: "/r" }, ete: { cta: { hiddenFields: ["lien"] } } };
    expect(resolveContent(doc, { season: "ete", seasonIds: IDS }).data).toEqual({ cta: { texte: "Réserver" } });
  });

  it("ignore une saison exclue par la clé seasons du document", () => {
    const doc = { seasons: ["hiver"], titre: "Ski", ete: { titre: "Rando" } };
    expect(availableSeasons(doc, IDS)).toEqual(["hiver"]);
    expect(resolveContent(doc, { season: "ete", seasonIds: IDS })).toMatchObject({ season: null, data: { titre: "Ski" } });
  });

  it("résout langue puis saison : saison(langue) → saison(défaut) → commun(langue) → commun(défaut)", () => {
    const fr = { titre: "Bienvenue", intro: "Texte FR", image: "/fr.webp", ete: { intro: "Été FR", titre: "Été" } };
    const en = { titre: "Welcome", intro: "", image: "", ete: { titre: "" } };
    expect(resolveContent(en, { season: null, seasonIds: IDS, defaultDoc: fr }).data).toEqual({ titre: "Welcome", intro: "Texte FR", image: "/fr.webp" });
    expect(resolveContent(en, { season: "ete", seasonIds: IDS, defaultDoc: fr }).data).toEqual({ titre: "Été", intro: "Été FR", image: "/fr.webp" });
    const enSummer = { ...en, ete: { intro: "Summer EN" } };
    expect(resolveContent(enSummer, { season: "ete", seasonIds: IDS, defaultDoc: fr }).data.intro).toBe("Summer EN");
  });

  it("ne fait pas hériter entre langues sans document de repli", () => {
    expect(resolveContent({ titre: "", image: "" }, { season: null, seasonIds: IDS }).data).toEqual({ titre: "", image: "" });
  });
});

describe("outils d'édition", () => {
  it("applyHidden ne touche pas un objet non masqué", () => {
    const value = { a: { b: 1 }, l: [{ hidden: true, x: 1 }, { x: 2 }] };
    expect(applyHidden(value)).toEqual({ a: { b: 1 }, l: [{ x: 2 }] });
  });

  it("dit d'où vient une valeur héritée", () => {
    const layers = [
      { id: "ete", data: { hero: { image: "" } } },
      { id: "commun", data: { hero: { image: "/a.webp" } } },
    ];
    expect(inheritedFrom(layers, ["hero", "image"])).toMatchObject({ layer: { id: "commun" }, value: "/a.webp" });
    expect(inheritedFrom(layers, ["hero", "titre"])).toBeNull();
  });

  it("compte les champs spécifiques d'une saison", () => {
    expect(countLeaves({ hero: { image: "/x", accroche: "" }, horaires: [{ a: 1 }], carte: { hidden: true } })).toBe(3);
    expect(countLeaves(undefined)).toBe(0);
  });
});

describe("adresses et canonical des pages saisonnières", () => {
  const URL = "/fr/restaurant/";
  const base = { url: URL, seasonIds: IDS };
  // Été retravaillé (page indépendante), hiver simple habillage.
  const doc = { titre: "Le Restaurant", hiver: { hero: { image: "/hiver.webp" } }, ete: { titre: "Le Restaurant en été", independent: true } };

  it("chaque saison a son adresse pour les visiteurs ; canonical vers la page principale tant qu'elle n'est pas indépendante", () => {
    expect(seasonalPage(doc, { ...base, view: "hiver", active: "hiver" })).toEqual({ season: "hiver", path: "/hiver/fr/restaurant/", canonical: URL, indexable: false });
    expect(seasonalPage({ titre: "x" }, { ...base, view: "ete", active: "hiver" })).toEqual({ season: "ete", path: "/ete/fr/restaurant/", canonical: URL, indexable: false });
  });

  it("une saison indépendante a une canonical auto-référente", () => {
    expect(seasonalPage(doc, { ...base, view: "ete", active: "hiver" })).toEqual({ season: "ete", path: "/ete/fr/restaurant/", canonical: "/ete/fr/restaurant/", indexable: true });
  });

  it("page principale : canonical sur elle-même, sauf quand elle affiche une saison indépendante (pas de contenu dupliqué)", () => {
    expect(seasonalPage(doc, { ...base, active: "hiver" })).toEqual({ season: "hiver", path: URL, canonical: URL, indexable: true });
    expect(seasonalPage(doc, { ...base, active: "ete" })).toEqual({ season: "ete", path: URL, canonical: "/ete/fr/restaurant/", indexable: false });
  });

  it("page principale neutre (main_page: neutral) : contenu commun, toujours canonique", () => {
    expect(seasonalPage(doc, { ...base, active: "ete", mainPage: "neutral" })).toEqual({ season: null, path: URL, canonical: URL, indexable: true });
    expect(indexablePaths(doc, { ...base, active: "ete", mainPage: "neutral" })).toEqual([URL, "/ete/fr/restaurant/"]);
  });

  it("sitemap : seulement les adresses canoniques", () => {
    expect(indexablePaths(doc, { ...base, active: "hiver" })).toEqual([URL, "/ete/fr/restaurant/"]);
    expect(indexablePaths(doc, { ...base, active: "ete" })).toEqual(["/ete/fr/restaurant/"]);
    expect(indexablePaths({ titre: "x" }, { ...base, active: "ete" })).toEqual([URL]);
  });

  it("saison absente du document (clé « seasons ») : pas d'adresse (404) ; repli de langue pris en compte", () => {
    expect(seasonalPage({ seasons: ["hiver"], titre: "x" }, { ...base, view: "ete", active: "hiver" })).toBeNull();
    const en = { titre: "The Restaurant" };
    expect(seasonalPage(en, { ...base, url: "/en/restaurant/", view: "ete", defaultDoc: doc })?.indexable).toBe(true);
  });

  it("modèle d'adresse configurable, accueil compris", () => {
    expect(seasonalPath("/{season}{url}", "hiver", "/")).toBe("/hiver/");
    expect(seasonalPath("/{season}{url}", "ete", "/hotel-megeve")).toBe("/ete/hotel-megeve");
    expect(seasonalPath("/saisons/{season}{url}", "ete", "fr/")).toBe("/saisons/ete/fr/");
  });
});
