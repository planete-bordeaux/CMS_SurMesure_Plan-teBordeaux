import { describe, expect, it } from "vitest";
import type { Field, SeasonsConfig } from "@/lib/config/schema";
import { parseContent, serializeContent, type Data } from "@/lib/content/document";
import { computeOperations, countChanges, projectValues, stripInternal, type Values } from "@/lib/content/values";
import { mergeThreeWay } from "@/lib/content/merge3";
import { diffDocuments } from "@/lib/content/diff";
import { validateValues } from "@/lib/content/validate";
import { expandSeasonFields } from "./fields";

const plain = { required: false, readonly: false, hidden: false } as const;
const string = (name: string, extra: Partial<Field> = {}) => ({ ...plain, name, label: name, type: "string", ...extra }) as Field;
const obj = (name: string, fields: Field[]) => ({ ...plain, name, label: name, type: "object", collapsed: false, fields }) as Field;
const list = (name: string, item: Field) => ({ ...plain, name, label: name, type: "list", collapsed: false, item }) as Field;

const FIELDS: Field[] = [
  string("titre", { required: true }),
  obj("hero", [{ ...string("image"), type: "image" } as Field, string("accroche")]),
  list("horaires", obj("h", [string("service"), string("horaire"), string("id", { hidden: true })])),
  obj("carte_hiver", [string("titre"), string("note")]),
];
const SEASONS: SeasonsConfig = {
  file: "content/saisons.json",
  timezone: "Europe/Paris",
  independentPath: "/{season}{url}",
  mainPage: "season",
  seo: true,
  list: [
    { id: "hiver", label: "Hiver", color: "#7f9db4" },
    { id: "ete", label: "Été", color: "#d9a441" },
  ],
};
const ALL = expandSeasonFields(FIELDS, SEASONS);

const JSON_DOC = `{
  "titre": "Le Restaurant",
  "hero": {
    "image": "/a.webp",
    "accroche": "Cuisine de saison"
  },
  "horaires": [
    {
      "service": "Dîner",
      "horaire": "19 h",
      "id": "d"
    }
  ],
  "personnalise": true
}
`;

const run = (text: string, format: "json" | "yaml" | "md", edit: (values: Values) => Values, transform?: Parameters<typeof computeOperations>[3]) => {
  const parsed = parseContent(text, format);
  const submitted = edit(structuredClone(projectValues(parsed.data as Data, ALL)));
  const ops = computeOperations(parsed.data, submitted, ALL, transform);
  return { ops, text: serializeContent(parsed, ops, text), submitted };
};

describe("couches saisonnières : projection et écriture", () => {
  it("ne produit aucune opération quand rien ne change", () => {
    expect(run(JSON_DOC, "json", (v) => v).ops).toEqual([]);
    const withLayer = JSON_DOC.replace('"personnalise"', '"ete": { "hero": { "image": "/t.webp", "accroche": "" }, "note": 1 },\n  "personnalise"');
    expect(run(withLayer, "json", (v) => v).ops).toEqual([]);
  });

  it("crée une surcharge sous <saison>.<chemin>, sans toucher au reste du fichier", () => {
    const r = run(JSON_DOC, "json", (v) => ({ ...v, ete: { hero: { image: "/terrasse.webp" } } }));
    expect(r.ops).toEqual([{ path: ["ete", "hero", "image"], value: "/terrasse.webp" }]);
    const expected = JSON_DOC.replace('  "personnalise": true\n}', '  "personnalise": true,\n  "ete": {\n    "hero": {\n      "image": "/terrasse.webp"\n    }\n  }\n}');
    expect(r.text).toBe(expected);
  });

  it("revenir au commun SUPPRIME la clé et nettoie les objets vides (rien d'écrit à \"\")", () => {
    const withLayer = JSON_DOC.replace('  "personnalise": true', '  "personnalise": true,\n  "ete": {\n    "hero": {\n      "image": "/terrasse.webp"\n    }\n  }');
    const r = run(withLayer, "json", (v) => ({ ...v, ete: { hero: { image: "" } } }));
    expect(r.ops).toEqual([{ path: ["ete", "hero", "image"], remove: true }]);
    expect(r.text).toBe(JSON_DOC);
  });

  it("conserve les clés inconnues de la couche et ne supprime que ce qui est vidé", () => {
    const withLayer = JSON_DOC.replace('  "personnalise": true', '  "personnalise": true,\n  "ete": { "hero": { "image": "/t.webp" }, "extra": 1 }');
    const r = run(withLayer, "json", (v) => ({ ...v, ete: { hero: {} } }));
    expect(JSON.parse(r.text).ete).toEqual({ extra: 1 });
  });

  it("personnaliser une liste copie la liste entière (clés masquées comprises) ; la supprimer revient à l'héritage", () => {
    const personalized = run(JSON_DOC, "json", (v) => ({
      ...v,
      ete: { horaires: [{ service: "Déjeuner", horaire: "12 h", id: "d", __origin: 0, __key: "k1" }] },
    }));
    expect(personalized.ops).toEqual([{ path: ["ete", "horaires"], value: [{ service: "Déjeuner", horaire: "12 h", id: "d" }] }]);
    const back = run(personalized.text, "json", (v) => ({ ...v, ete: { ...(v.ete as Values), horaires: [] } }));
    expect(back.ops).toEqual([{ path: ["ete", "horaires"], remove: true }]);
    expect(JSON.parse(back.text)).not.toHaveProperty("ete");
  });

  it("masque un objet ou des champs (hidden, hiddenFields) et revient en arrière proprement", () => {
    const hidden = run(JSON_DOC, "json", (v) => ({ ...v, ete: { carte_hiver: { hidden: true }, hero: { hiddenFields: ["accroche"] } } }));
    expect(JSON.parse(hidden.text).ete).toEqual({ carte_hiver: { hidden: true }, hero: { hiddenFields: ["accroche"] } });
    const shown = run(hidden.text, "json", (v) => ({ ...v, ete: { carte_hiver: { hidden: false }, hero: { hiddenFields: [] } } }));
    expect(shown.text).toBe(JSON_DOC);
    // Le commutateur de l'éditeur renvoie false : la clé « hidden » disparaît, elle n'est jamais écrite à false.
    const off = run(hidden.text, "json", (v) => ({ ...v, ete: { ...(v.ete as Values), carte_hiver: { hidden: false } } }));
    expect(JSON.parse(off.text).ete).not.toHaveProperty("carte_hiver");
  });

  it("page indépendante et référencement de la saison", () => {
    const r = run(JSON_DOC, "json", (v) => ({ ...v, hiver: { independent: true, seo: { title: "Ski", description: "" } } }));
    expect(JSON.parse(r.text).hiver).toEqual({ independent: true, seo: { title: "Ski" } });
  });

  it("nettoie le HTML des valeurs saisonnières comme celles du commun", () => {
    const seen: string[] = [];
    run(JSON_DOC, "json", (v) => ({ ...v, ete: { titre: "<b>Été</b>" } }), (field, value) => {
      seen.push(field.name);
      return typeof value === "string" ? value.replace(/<[^>]+>/g, "") : value;
    });
    expect(seen).toContain("titre");
  });

  it("compte les modifications de commun et de saison ensemble", () => {
    const base = projectValues(JSON.parse(JSON_DOC), ALL);
    const mine = { ...structuredClone(base), titre: "Nouveau", ete: { hero: { image: "/t.webp" } } };
    expect(countChanges(base, mine, ALL)).toBe(2);
  });

  it("YAML : la suppression garde commentaires et mise en forme", () => {
    const yaml = `# Accueil\ntitre: Le Restaurant   # titre\nhero:\n  image: /a.webp\nete:\n  hero:\n    image: /t.webp\nautre: 1\n`;
    const r = run(yaml, "yaml", (v) => ({ ...v, ete: { hero: { image: "" } } }));
    expect(r.text).toBe(`# Accueil\ntitre: Le Restaurant   # titre\nhero:\n  image: /a.webp\nautre: 1\n`);
  });

  it("YAML : une surcharge s'écrit et un simple changement de texte reste chirurgical", () => {
    const yaml = `titre: Le Restaurant # c\nete:\n  titre: Été # c2\n`;
    const r = run(yaml, "yaml", (v) => ({ ...v, ete: { titre: "Été 2027" } }));
    expect(r.text).toBe(`titre: Le Restaurant # c\nete:\n  titre: Été 2027 # c2\n`);
  });

  it("Markdown : les variantes vivent dans le frontmatter, le corps est intact", () => {
    const md = `---\ntitre: Suite\nete:\n  titre: Suite Été\n---\n\nCorps **libre**.\n`;
    const r = run(md, "md", (v) => ({ ...v, ete: { titre: "" } }));
    expect(r.text).toBe(`---\ntitre: Suite\n---\n\nCorps **libre**.\n`);
  });

  it("valide les couches sans exiger les champs obligatoires du commun", () => {
    const values = { ...projectValues(JSON.parse(JSON_DOC), ALL), ete: { titre: "" } };
    expect(validateValues(values, ALL)).toEqual({ ok: true });
    expect(validateValues({ ...values, titre: "" }, ALL)).toMatchObject({ ok: false });
  });

  it("fusionne à trois versions couche par couche : deux personnes, deux champs d'Été", () => {
    const base = projectValues(JSON.parse(JSON_DOC), ALL);
    const mine = { ...structuredClone(base), ete: { hero: { image: "/mine.webp" } } };
    const theirs = { ...structuredClone(base), ete: { hero: { accroche: "Leur accroche" } } };
    const result = mergeThreeWay(base, mine, theirs, ALL);
    expect(result.conflicts).toEqual([]);
    expect(stripInternal(result.merged.ete)).toEqual({ hero: { image: "/mine.webp", accroche: "Leur accroche" } });
    const clash = mergeThreeWay(base, mine, { ...structuredClone(base), ete: { hero: { image: "/leur.webp" } } }, ALL);
    expect(clash.conflicts.map((c) => c.labels.join(" › "))).toEqual(["Été › hero › image"]);
  });

  it("nomme la saison dans l'historique lisible", () => {
    const before = JSON.parse(JSON_DOC) as Data;
    const after = { ...before, ete: { hero: { image: "/t.webp" } } };
    const { changes } = diffDocuments(before, after, ALL);
    expect(changes.map((c) => c.labels.join(" › "))).toEqual(["Été › hero › image"]);
  });
});
