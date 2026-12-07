import { describe, expect, it } from "vitest";
import { parseConfig } from "@/lib/config/parse";
import type { Field } from "@/lib/config/schema";
import { applyOperations, checkOperations, parseDotted, pathLabel, schemaSummary } from "./proposals";

const CONFIG = `site: { name: Test }
content:
  - name: page
    type: file
    path: content/page.json
    fields:
      - { name: page, type: string, readonly: true }
      - name: hero
        type: object
        fields:
          - { name: titre, label: Titre, type: string, required: true, max: 60 }
          - { name: lien, type: url }
      - name: boutons
        label: Boutons
        type: list
        item:
          type: object
          fields:
            - { name: texte, label: Texte, type: string, required: true }
            - name: style
              type: select
              options: [plein, contour]
      - { name: secret, type: string, hidden: true }
      - name: autres
        type: list
        item:
          type: object
          fields:
            - { name: texte, label: Texte, type: string, required: true }
            - name: style
              type: select
              options: [plein, contour]
      - name: tags
        type: list
        item: { type: string }
`;
const parsed = parseConfig(CONFIG);
if (!parsed.ok) throw new Error("config");
const fields = parsed.config.content[0]!.fields as Field[];
const values = { page: "accueil", hero: { titre: "Bienvenue", lien: "/carte" }, boutons: [{ texte: "Réserver", style: "plein", extra: "clé inconnue" }], secret: "x" };
const op = (action: string, chemin: string, valeur?: unknown) => ({ action, chemin, ...(valeur === undefined ? {} : { valeur_json: JSON.stringify(valeur) }) });

describe("assistant : opérations proposées par Claude", () => {
  it("lit les chemins pointés et refuse les chemins piégés", () => {
    expect(parseDotted("boutons.0.texte")).toEqual(["boutons", 0, "texte"]);
    expect(parseDotted("__proto__.x")).toBeNull();
    expect(parseDotted("a..b")).toBeNull();
    expect(pathLabel(fields, ["boutons", 0, "texte"])).toBe("Boutons › 1 › Texte");
  });

  it("accepte une modification valide, refuse un champ inconnu, verrouillé, caché ou une valeur invalide", () => {
    const { accepted, rejected } = checkOperations(fields, values, [
      op("modifier", "hero.titre", "Le grill de Megève"),
      op("modifier", "hero.inconnu", "x"),
      op("modifier", "page", "pirate"),
      op("modifier", "secret", "y"),
      op("modifier", "hero.titre", "x".repeat(80)),
      op("modifier", "boutons.0.style", "fluo"),
      { action: "effacer", chemin: "hero.titre" },
      { action: "modifier", chemin: "hero.lien", valeur_json: "{pas du json" },
    ]);
    expect(accepted.map((a) => a.path.join("."))).toEqual(["hero.titre"]);
    expect(rejected.map((r) => r.path)).toEqual(["hero.inconnu", "page", "secret", "hero.titre", "boutons.0.style", "hero.titre", "hero.lien"]);
  });

  it("une liste d'objets ne se remplace pas d'un bloc : on ajoute, on supprime, on modifie un champ", () => {
    const whole = checkOperations(fields, values, [op("modifier", "boutons", [{ texte: "A" }])]);
    expect(whole.accepted).toHaveLength(0);
    const { accepted, rejected } = checkOperations(fields, values, [
      op("ajouter", "boutons.1", { texte: "Voir la carte", style: "contour" }),
      op("modifier", "boutons.1.texte", "La carte"),
      op("ajouter", "boutons.5", { texte: "Trop loin" }),
      op("supprimer", "boutons.0"),
      op("ajouter", "boutons.0", { style: "plein" }),
    ]);
    expect(accepted.map((a) => `${a.action} ${a.path.join(".")}`)).toEqual(["ajouter boutons.1", "modifier boutons.1.texte", "supprimer boutons.0"]);
    expect(rejected.map((r) => r.path)).toEqual(["boutons.5", "boutons.0"]);
  });

  it("applique les opérations en gardant les éléments existants tels quels (clés inconnues comprises)", () => {
    const { accepted } = checkOperations(fields, values, [op("ajouter", "boutons.1", { texte: "Carte", style: "contour" }), op("modifier", "boutons.0.texte", "Réserver une table")]);
    const result = applyOperations(values, accepted);
    expect(result.values).toMatchObject({ boutons: [{ texte: "Réserver une table", style: "plein", extra: "clé inconnue" }, { texte: "Carte", style: "contour" }] });
    // La liste réécrite couvre le champ modifié dedans : un seul chemin à reporter dans le formulaire.
    expect(result.paths).toEqual([["boutons"]]);
    // Les valeurs d'origine ne sont pas modifiées.
    expect(values.boutons).toHaveLength(1);
  });

  it("déplace un élément dans sa liste ou vers une liste de même forme (position finale, après le retrait)", () => {
    const three = { ...values, boutons: [{ texte: "A" }, { texte: "B" }, { texte: "C", extra: 1 }], autres: [{ texte: "Z" }], tags: ["x", "y"] };
    const mv = (chemin: string, vers: string) => ({ action: "deplacer", chemin, vers });
    const { accepted, rejected } = checkOperations(fields, three, [
      mv("boutons.2", "boutons.0"),
      mv("boutons.0", "autres.1"),
      mv("boutons.0", "tags.0"),
      mv("boutons.0", "boutons.9"),
      mv("boutons.0", "boutons.0"),
      mv("tags.1", "tags.0"),
      mv("boutons.0", "page.0"),
    ]);
    expect(accepted.map((a) => `${a.path.join(".")}→${a.to?.join(".")}`)).toEqual(["boutons.2→boutons.0", "boutons.0→autres.1", "tags.1→tags.0"]);
    expect(rejected.map((r) => r.path)).toEqual(["boutons.0", "boutons.0", "boutons.0", "boutons.0"]);
    const result = applyOperations(three, accepted);
    // C (avec sa clé inconnue) passe en tête, puis part dans « autres » : boutons = A, B.
    expect(result.values).toMatchObject({ boutons: [{ texte: "A" }, { texte: "B" }], autres: [{ texte: "Z" }, { texte: "C", extra: 1 }], tags: ["y", "x"] });
    expect(result.paths.map((p) => p.join("."))).toEqual(["boutons", "autres", "tags"]);
  });

  it("résume le schéma sans les champs cachés", () => {
    const lines = schemaSummary(fields).join("\n");
    expect(lines).toContain("- hero.titre : string — « Titre » (obligatoire, max 60)");
    expect(lines).toContain("boutons.N.style : select (plein | contour)");
    expect(lines).toContain("page : string");
    expect(lines).toContain("lecture seule");
    expect(lines).not.toContain("secret");
  });
});
