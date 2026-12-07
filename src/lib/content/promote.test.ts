import { describe, expect, it } from "vitest";
import type { Field, ObjectField, Promotion } from "@/lib/config/schema";
import { parseConfig } from "@/lib/config/parse";
import {
  buildPromotedItem,
  fillAlternatives,
  fillPromoteTemplate,
  isPromoted,
  promoteApplies,
  promoteKey,
  promoteListField,
  promoteTarget,
  withPromoted,
  withoutPromoted,
} from "./promote";

const base = { label: "x", required: false, readonly: false, hidden: false } as const;
const f = (name: string, type: string, extra: object = {}) => ({ ...base, name, type, ...extra }) as Field;

const article = {
  titre: "Le Marché & la fête",
  url: "",
  art: {
    corps: [
      { titre: "Intro", modele: "a" },
      { image: "", texte: "<p> </p>" },
      { image: "/medias/marche.jpg", image_alt: "Le marché" },
      { texte: "<p>Samedi 13 et <b>dimanche 14 décembre</b>, rendez-vous à Planète Bordeaux pour préparer vos fêtes.</p>" },
    ],
  },
};
const ctx = { data: article, slug: "marche-de-noel", locale: "fr", today: "2026-12-07" };

const card = f("item", "object", {
  fields: [f("lien", "string"), f("image", "image"), f("sous_titre", "string"), f("texte", "text"), f("etiquette", "string"), f("decalage", "object", { fields: [f("x", "number")] }), f("modele", "string", { hidden: true })],
}) as ObjectField;

const promotion: Promotion = {
  label: "l'accueil",
  file: "site/contenu/pages/{locale}/accueil.json",
  list: "actualites.faces",
  match: "lien",
  position: "start",
  max: 3,
  item: {
    lien: ["{url}", "/actualites/{$slug}"],
    image: ["{art.corps.*.image}", "/_da/img/defaut.webp"],
    sous_titre: ["{titre}"],
    texte: ["{art.corps.*.texte|texte|40}"],
    etiquette: ["Actualité"],
    modele: ["mb1f70d5e"],
  },
};

describe("modèles de carte", () => {
  it("lit les chemins, le premier élément rempli d'une liste (*) et les variables", () => {
    expect(fillPromoteTemplate("{titre}", ctx)).toBe("Le Marché & la fête");
    expect(fillPromoteTemplate("{art.corps.*.image}", ctx)).toBe("/medias/marche.jpg");
    expect(fillPromoteTemplate("{art.corps.0.titre}", ctx)).toBe("Intro");
    expect(fillPromoteTemplate("/{$locale}/{$slug} · {$today}", ctx)).toBe("/fr/marche-de-noel · 2026-12-07");
  });
  it("filtres : texte brut, coupe au mot, échappement HTML", () => {
    expect(fillPromoteTemplate("{art.corps.*.texte|texte}", ctx)).toBe(
      "Samedi 13 et dimanche 14 décembre, rendez-vous à Planète Bordeaux pour préparer vos fêtes.",
    );
    expect(fillPromoteTemplate("{art.corps.*.texte|texte|40}", ctx)).toBe("Samedi 13 et dimanche 14 décembre…");
    expect(fillPromoteTemplate('<a href="/x">{titre|html}</a>', ctx)).toBe('<a href="/x">Le Marché &amp; la fête</a>');
    expect(() => fillPromoteTemplate("{titre|majuscules}", ctx)).toThrow(/Filtre inconnu/);
  });
  it("un repère vide fait passer à la solution de repli suivante", () => {
    expect(fillPromoteTemplate("{url}", ctx)).toBeNull();
    expect(fillAlternatives(["{url}", "/actualites/{$slug}"], ctx)).toBe("/actualites/marche-de-noel");
    expect(fillAlternatives(["{introuvable}"], ctx)).toBe("");
  });
});

describe("carte et liste", () => {
  it("construit la carte dans l'ordre du schéma, champ masqué compris, sans les champs non décrits", () => {
    const built = buildPromotedItem(promotion, ctx, card);
    expect(Object.keys(built)).toEqual(["lien", "image", "sous_titre", "texte", "etiquette", "modele"]);
    expect(built).toMatchObject({ lien: "/actualites/marche-de-noel", image: "/medias/marche.jpg", modele: "mb1f70d5e" });
    expect(() => buildPromotedItem({ ...promotion, item: { inconnu: ["x"] } }, ctx, card)).toThrow(/inconnu/);
  });
  it("ajoute en tête une seule fois et garde au plus « max » éléments", () => {
    const list = [{ lien: "/a" }, { lien: "/actualites/marche-de-noel", texte: "ancienne" }, { lien: "/b" }];
    const next = withPromoted(list, promotion, buildPromotedItem(promotion, ctx, card));
    expect(next.map((x) => (x as { lien: string }).lien)).toEqual(["/actualites/marche-de-noel", "/a", "/b"]);
    const full = withPromoted([{ lien: "/a" }, { lien: "/b" }, { lien: "/c" }], promotion, { lien: "/n" });
    expect(full.map((x) => (x as { lien: string }).lien)).toEqual(["/n", "/a", "/b"]);
    const end = withPromoted([{ lien: "/a" }, { lien: "/b" }, { lien: "/c" }], { ...promotion, position: "end" }, { lien: "/n" });
    expect(end.map((x) => (x as { lien: string }).lien)).toEqual(["/b", "/c", "/n"]);
  });
  it("détecte et retire la carte du document", () => {
    const key = promoteKey(promotion, ctx);
    const list = [{ lien: "/a" }, { lien: key }];
    expect(isPromoted(list, promotion, key)).toBe(true);
    expect(withoutPromoted(list, promotion, key)).toEqual([{ lien: "/a" }]);
    expect(isPromoted(list, promotion, "")).toBe(false);
  });
  it("cible et langues", () => {
    expect(promoteTarget(promotion, "en")).toBe("site/contenu/pages/en/accueil.json");
    expect(promoteApplies(promotion, "fr")).toBe(true);
    expect(promoteApplies(promotion, undefined)).toBe(false);
    expect(promoteApplies({ ...promotion, locales: ["en"] }, "fr")).toBe(false);
    expect(promoteListField([f("actualites", "object", { fields: [f("faces", "list", { item: card })] })], "actualites.faces")?.type).toBe("list");
    expect(promoteListField([f("actualites", "object", { fields: [] })], "actualites.faces")).toBeUndefined();
  });
});

describe("config promote", () => {
  const config = (promote: string) => `
site: { name: Démo, locales: [fr, en] }
content:
  - name: accueil
    type: file
    path: pages/{locale}/accueil.json
    fields:
      - name: actualites
        type: object
        fields:
          - name: faces
            type: list
            item:
              type: object
              fields: [{ name: lien, type: string }, { name: titre, type: string }]
  - name: articles
    type: collection
    path: articles/{locale}
    fields: [{ name: titre, type: string }, { name: url, type: string }]
    promote:
${promote}
`;
  it("normalise les modèles en listes de repli", () => {
    const result = parseConfig(
      config(`      - { label: "l'accueil", file: "pages/{locale}/accueil.json", list: actualites.faces, match: lien, item: { lien: ["{url}", "/a/{$slug}"], titre: "{titre}" } }`),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const promote = result.config.content[1]!.promote!;
    expect(promote[0]).toMatchObject({ position: "start", item: { lien: ["{url}", "/a/{$slug}"], titre: ["{titre}"] } });
  });
  it("signale un fichier, une liste ou un champ de carte inconnus", () => {
    const result = parseConfig(
      config(`      - { label: x, file: "pages/{locale}/autre.json", list: actualites.faces, match: lien, item: { lien: "{url}" } }
      - { label: y, file: "pages/{locale}/accueil.json", list: actualites.titre, match: lien, item: { lien: "{url}" } }
      - { label: z, file: "pages/{locale}/accueil.json", list: actualites.faces, match: lien, item: { lien: "{url}", photo: "{titre}" } }
      - { label: w, file: "pages/{locale}/accueil.json", list: actualites.faces, match: url, item: { lien: "{url}" } }`),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const messages = result.issues.map((e) => e.message).join("\n");
    expect(messages).toMatch(/autre\.json » ne correspond à aucun contenu/);
    expect(messages).toMatch(/n'est pas une liste d'objets/);
    expect(messages).toMatch(/« photo » n'est pas un champ/);
    expect(messages).toMatch(/« url » doit être l'un des champs/);
  });
});
