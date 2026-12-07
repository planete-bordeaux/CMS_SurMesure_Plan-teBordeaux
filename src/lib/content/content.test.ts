import { describe, expect, it } from "vitest";
import { parseConfig } from "@/lib/config/parse";
import type { Field } from "@/lib/config/schema";
import { parseContent, serializeContent } from "./document";
import { computeOperations, countChanges, deepEqual, projectValues, stripInternal, ORIGIN, type Values } from "./values";
import { diffDocuments, diffWords } from "./diff";
import { mergeThreeWay, resolveConflict } from "./merge3";
import { validateValues } from "./validate";
import { sanitizeRichText } from "@/lib/security/sanitize-html";

const config = (() => {
  const result = parseConfig(`site: { name: Démo, locales: [fr, en] }
media: { dir: site/assets/medias, public_path: /assets/medias }
content:
  - name: pages
    type: collection
    path: "content/pages/{locale}"
    fields:
      - { name: page, type: string, readonly: true }
      - name: seo
        type: object
        fields:
          - { name: title, label: Balise title, type: seo_title }
          - { name: description, label: Meta description, type: seo_description }
      - name: textes
        type: list
        summary: "{zone}"
        item:
          type: object
          fields:
            - { name: id, type: string, hidden: true }
            - { name: zone, label: Emplacement, type: string, readonly: true }
            - { name: texte, label: Texte, type: richtext }
      - { name: tags, type: list, item: { type: string } }
  - name: chambres
    type: collection
    path: content/chambres
    format: md
    fields:
      - { name: titre, type: string, required: true }
      - { name: prix, type: number, min: 0 }
      - { name: vue_lac, type: boolean }
  - name: offres
    type: file
    path: content/offres.yml
    fields:
      - { name: titre, type: string }
      - { name: actif, type: boolean }
`);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.config;
})();

const pagesFields = config.content[0]!.fields;
const chambresFields = config.content[1]!.fields;
const offresFields = config.content[2]!.fields;

const PAGE_JSON = `{
  "page": "Accueil",
  "url": "/fr",
  "seo": {
    "title": "Hôtel Démo — au bord du lac",
    "description": "Un hôtel calme.",
    "og_image": "/assets/medias/og.webp"
  },
  "textes": [
    {
      "id": "hero.titre",
      "zone": "Bloc 1 — Titre",
      "texte": "À PROPOS DE<br><em>Hôtel Démo</em>",
      "mots": 4
    },
    {
      "id": "hero.intro",
      "zone": "Bloc 1 — Introduction",
      "texte": "<p>Bienvenue.</p>"
    }
  ],
  "tags": ["lac", "spa"],
  "technique": { "version": 3 }
}
`;

function save(text: string, format: "json" | "yaml" | "md", fields: Field[], mutate: (values: Values) => void) {
  const parsed = parseContent(text, format);
  const values = projectValues(parsed.data, fields);
  const edited = structuredClone(values);
  mutate(edited);
  const ops = computeOperations(parsed.data, edited, fields, (field, value) =>
    field.type === "richtext" && typeof value === "string" ? sanitizeRichText(value) : value,
  );
  return { ops, text: serializeContent(parsed, ops, text) };
}

describe("documents JSON", () => {
  it("ne réécrit rien si rien ne change (octets identiques)", () => {
    const { ops, text } = save(PAGE_JSON, "json", pagesFields, () => {});
    expect(ops).toEqual([]);
    expect(text).toBe(PAGE_JSON);
  });

  it("modifie un seul champ et conserve clés inconnues, ordre et formatage", () => {
    const { ops, text } = save(PAGE_JSON, "json", pagesFields, (v) => {
      (v.seo as Values).title = "Nouveau titre";
    });
    expect(ops).toEqual([{ path: ["seo", "title"], value: "Nouveau titre" }]);
    const before = PAGE_JSON.split("\n");
    const after = text.split("\n");
    const changed = after.filter((line, i) => line !== before[i]);
    // Seule la ligne du titre change… sauf le tableau court reformaté par JSON.stringify.
    expect(changed.some((l) => l.includes("Nouveau titre"))).toBe(true);
    const data = JSON.parse(text);
    expect(Object.keys(data)).toEqual(["page", "url", "seo", "textes", "tags", "technique"]);
    expect(data.url).toBe("/fr");
    expect(data.seo.og_image).toBe("/assets/medias/og.webp");
    expect(data.textes[0].mots).toBe(4);
    expect(data.technique).toEqual({ version: 3 });
    expect(text.endsWith("}\n")).toBe(true);
  });

  it("n'écrit pas les champs readonly ni hidden", () => {
    const { ops } = save(PAGE_JSON, "json", pagesFields, (v) => {
      v.page = "Piraté";
      ((v.textes as Values[])[0]!).zone = "Piraté";
      ((v.textes as Values[])[0]!).id = "piraté";
    });
    expect(ops).toEqual([]);
  });

  it("ne nettoie que les valeurs modifiées (HTML existant intact)", () => {
    const { ops, text } = save(PAGE_JSON, "json", pagesFields, (v) => {
      ((v.textes as Values[])[1]!).texte = '<p onclick="x()">Bonjour <script>alert(1)</script><strong>à tous</strong></p>';
    });
    expect(ops).toEqual([{ path: ["textes", 1, "texte"], value: "<p>Bonjour <strong>à tous</strong></p>" }]);
    expect(JSON.parse(text).textes[0].texte).toBe("À PROPOS DE<br><em>Hôtel Démo</em>");
  });

  it("réordonne une liste en gardant les clés inconnues de chaque élément", () => {
    const { text } = save(PAGE_JSON, "json", pagesFields, (v) => {
      const list = v.textes as Values[];
      list.reverse();
      list.push({ zone: "ignorée", texte: "<p>Nouveau</p>", id: "x" });
    });
    const data = JSON.parse(text);
    expect(data.textes.map((t: Values) => t.id)).toEqual(["hero.intro", "hero.titre", ""]);
    expect(data.textes[1].mots).toBe(4);
    // Nouvel élément : champs du schéma, readonly/hidden à leur valeur vide.
    expect(data.textes[2]).toEqual({ id: "", zone: "", texte: "<p>Nouveau</p>" });
  });

  it("supprime un élément de liste", () => {
    const { text } = save(PAGE_JSON, "json", pagesFields, (v) => {
      (v.textes as Values[]).splice(0, 1);
    });
    const data = JSON.parse(text);
    expect(data.textes).toHaveLength(1);
    expect(data.textes[0].id).toBe("hero.intro");
  });

  it("conserve tabulations, CRLF, absence de retour final et échappements ASCII", () => {
    const tabbed = '{\r\n\t"page": "Accueil",\r\n\t"seo": {\r\n\t\t"title": "Caf\\u00e9"\r\n\t}\r\n}';
    const { text } = save(tabbed, "json", pagesFields, (v) => {
      (v.seo as Values).title = "Crème brûlée";
    });
    expect(text).toBe('{\r\n\t"page": "Accueil",\r\n\t"seo": {\r\n\t\t"title": "Cr\\u00e8me br\\u00fbl\\u00e9e"\r\n\t}\r\n}');
  });

  it("ajoute un champ absent du fichier sans toucher au reste", () => {
    const { text } = save('{\n  "page": "Contact"\n}\n', "json", pagesFields, (v) => {
      (v.seo as Values).title = "Contact";
    });
    expect(text).toBe('{\n  "page": "Contact",\n  "seo": {\n    "title": "Contact"\n  }\n}\n');
  });
});

describe("documents YAML et Markdown", () => {
  const YAML = `# Offre du moment
titre: "Escapade au lac"   # affichée en page d'accueil
actif: false
extra:
  cle: valeur
`;

  it("garde commentaires et guillemets en YAML", () => {
    const { text } = save(YAML, "yaml", offresFields, (v) => {
      v.actif = true;
    });
    expect(text).toBe(YAML.replace("actif: false", "actif: true"));
  });

  it("garde le style des chaînes modifiées", () => {
    const { text } = save(YAML, "yaml", offresFields, (v) => {
      v.titre = "Week-end spa";
    });
    expect(text).toContain('titre: "Week-end spa"   # affichée en page d\'accueil');
  });

  const MD = `---
titre: Suite panoramique
prix: 290
vue_lac: true
photo: /assets/medias/suite.webp
---

La suite **panoramique** donne sur le lac.
`;

  it("modifie le corps sans toucher au frontmatter", () => {
    const { text } = save(MD, "md", chambresFields, (v) => {
      v.body = "\nNouveau texte.\n";
    });
    expect(text).toBe(MD.replace("\nLa suite **panoramique** donne sur le lac.\n", "\nNouveau texte.\n"));
  });

  it("modifie le frontmatter sans toucher au corps ni aux clés inconnues", () => {
    const { text } = save(MD, "md", chambresFields, (v) => {
      v.prix = 310;
    });
    expect(text).toBe(MD.replace("prix: 290", "prix: 310"));
  });

  it("est identique à l'octet près sans modification", () => {
    expect(save(MD, "md", chambresFields, () => {}).text).toBe(MD);
    expect(save(YAML, "yaml", offresFields, () => {}).text).toBe(YAML);
  });
});

describe("comparaison des valeurs", () => {
  it("une clé à undefined vaut une clé absente", () => {
    expect(deepEqual({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    expect(deepEqual({ a: 1 }, { a: 1, b: undefined })).toBe(true);
    expect(deepEqual({ a: 1, b: undefined }, { a: 1, b: null })).toBe(false);
  });

  it("couche saisonnière : un champ objet laissé vide dans une liste ne compte pas comme une modification", () => {
    const fields: Field[] = [
      {
        name: "textes",
        type: "list",
        sparse: true,
        item: {
          type: "object",
          fields: [
            { name: "texte", type: "string" },
            { name: "decalage", type: "object", fields: [{ name: "x", type: "number" }, { name: "y", type: "number" }] },
          ],
        },
      } as Field,
    ];
    // Liste personnalisée pour une saison, rechargée après un enregistrement : la clé vide n'est pas un changement.
    const before = { textes: [{ texte: "Bonjour" }] } as Values;
    const after = { textes: [{ texte: "Bonjour", decalage: undefined }] } as Values;
    expect(countChanges(before, after, fields)).toBe(0);
  });
});

describe("validation des valeurs", () => {
  it("valide les champs obligatoires et les bornes", () => {
    const result = validateValues({ titre: "", prix: -5, vue_lac: true, body: "" }, chambresFields);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.titre).toBe("Ce champ est obligatoire.");
      expect(result.errors.prix).toContain("supérieure ou égale à 0");
    }
    expect(validateValues({ titre: "Suite", prix: 10, vue_lac: false, body: "" }, chambresFields).ok).toBe(true);
  });

  it("champ json : texte d'un objet ou d'un tableau JSON, vide permis, le reste refusé avec la raison", () => {
    const parsed = parseConfig(`site: { name: T }
content:
  - name: p
    type: file
    path: p.json
    fields:
      - name: seo
        type: object
        fields:
          - { name: donnees_structurees, type: json, rows: 8 }
`);
    if (!parsed.ok) throw new Error("config");
    const fields = parsed.config.content[0]!.fields as Field[];
    const check = (text: string) => validateValues({ seo: { donnees_structurees: text } }, fields);
    expect(check("").ok).toBe(true);
    expect(check('{"@context":"https://schema.org","@type":"Restaurant"}').ok).toBe(true);
    expect(check('[{"@type":"FAQPage"}]').ok).toBe(true);
    const broken = check('{"@type": "Restaurant",}');
    expect(broken.ok).toBe(false);
    if (!broken.ok) expect(broken.errors["seo.donnees_structurees"]).toMatch(/^JSON invalide/);
    const scalar = check('"texte"');
    expect(scalar.ok).toBe(false);
    if (!scalar.ok) expect(scalar.errors["seo.donnees_structurees"]).toContain("objet");
  });

  it("accepte les valeurs projetées d'un vrai fichier", () => {
    const values = projectValues(parseContent(PAGE_JSON, "json").data, pagesFields);
    expect(validateValues(values, pagesFields).ok).toBe(true);
  });
});

describe("diff et fusion", () => {
  it("produit un diff lisible avec les libellés", () => {
    const before = JSON.parse(PAGE_JSON);
    const after = structuredClone(before);
    after.seo.title = "Autre titre";
    after.textes[0].texte = "Nouveau";
    const { changes } = diffDocuments(before, after, pagesFields);
    expect(changes.map((c) => c.labels.join(" › "))).toEqual(["Seo › Balise title", "Textes › Bloc 1 — Titre › Texte"]);
    expect(diffDocuments(before, { ...before, technique: {} }, pagesFields)).toEqual({ changes: [], otherChanges: true });
  });

  it("diffe mot à mot", () => {
    expect(diffWords("un hôtel calme", "un hôtel très calme")).toEqual([
      { type: "equal", text: "un hôtel " },
      { type: "insert", text: "très " },
      { type: "equal", text: "calme" },
    ]);
  });

  it("fusionne automatiquement ce qui ne se chevauche pas", () => {
    const base = projectValues(JSON.parse(PAGE_JSON), pagesFields);
    const mine = structuredClone(base);
    (mine.seo as Values).title = "Mon titre";
    const theirs = structuredClone(base);
    (theirs.seo as Values).description = "Leur description";
    const { merged, conflicts, autoMerged } = mergeThreeWay(base, mine, theirs, pagesFields);
    expect(conflicts).toEqual([]);
    expect(autoMerged).toBe(1);
    expect(merged.seo).toMatchObject({ title: "Mon titre", description: "Leur description" });
  });

  it("signale les champs modifiés des deux côtés", () => {
    const base = projectValues(JSON.parse(PAGE_JSON), pagesFields);
    const mine = structuredClone(base);
    (mine.seo as Values).title = "Mon titre";
    const theirs = structuredClone(base);
    (theirs.seo as Values).title = "Leur titre";
    const { merged, conflicts } = mergeThreeWay(base, mine, theirs, pagesFields);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]!.labels).toEqual(["Seo", "Balise title"]);
    expect((merged.seo as Values).title).toBe("Mon titre");
    expect((resolveConflict(merged, conflicts[0]!, "theirs").seo as Values).title).toBe("Leur titre");
  });

  it("retire les index d'origine quand une liste est en conflit", () => {
    const base = projectValues(JSON.parse(PAGE_JSON), pagesFields);
    const mine = structuredClone(base);
    (mine.textes as Values[]).pop();
    const theirs = structuredClone(base);
    (theirs.textes as Values[]).reverse();
    const { merged, conflicts } = mergeThreeWay(base, mine, theirs, pagesFields);
    expect(conflicts).toHaveLength(1);
    expect((merged.textes as Values[])[0]![ORIGIN]).toBeUndefined();
    expect(stripInternal(merged.textes)).toEqual(stripInternal(mine.textes));
  });
});
