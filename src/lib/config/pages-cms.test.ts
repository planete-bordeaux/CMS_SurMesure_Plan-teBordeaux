import { describe, expect, it } from "vitest";
import { convertPagesCms } from "./pages-cms";
import { parseConfig } from "./parse";

// Extrait anonymisé d'un .pages.yml réel de l'agence (même structure).
const PAGES_YML = `
media:
  input: site/assets/medias
  output: /assets/medias
  categories: [image, document]
settings:
  content:
    merge: true
content:
  - name: pages-fr
    label: "Pages — Français"
    type: collection
    path: content/pages/fr
    format: json
    filename: "{primary}.json"
    view:
      fields: [page, url]
      primary: page
      default: { sort: url, order: asc }
    operations: { create: false, rename: false, delete: false }
    fields:
      - { name: page, label: Page, type: string, readonly: true }
      - { name: url, label: Adresse, type: string, readonly: true }
      - name: seo
        label: SEO
        type: object
        fields:
          - { name: title, label: Balise title, type: string }
          - { name: og_image, label: Image de partage, type: image }
      - name: textes
        label: Textes
        type: object
        list:
          collapsible: { collapsed: true, summary: "{fields.zone} · {fields.type}" }
        fields:
          - { name: id, type: string, hidden: true }
          - { name: zone, label: Emplacement, type: string, readonly: true }
          - { name: texte, label: Texte, type: rich-text, options: { format: html, media: false } }
  - name: documents
    label: Documents
    type: file
    path: content/documents.json
    format: json
    fields:
      - name: documents
        type: object
        list: true
        fields:
          - { name: fichier, label: Fichier PDF, type: file, options: { path: site/assets/medias/pdf, extensions: [pdf] } }
  - name: reglages
    label: Réglages
    type: file
    path: content/reglages.json
    format: json
    fields:
      - { name: images_menu, label: Images du menu, type: image, list: true }
      - { name: telephone, type: string, pattern: { regex: "^[+0-9 ]+$", message: "Numéro invalide" } }
`;

describe("migration Pages CMS", () => {
  it("ignore les colonnes qui ne correspondent à aucun champ", () => {
    const { yaml, notes } = convertPagesCms(PAGES_YML.replace("      - { name: url, label: Adresse, type: string, readonly: true }\n", ""));
    expect(parseConfig(yaml).ok).toBe(true);
    expect(notes).toEqual(["pages-fr : colonnes ignorées (url).", "pages-fr : tri « url » ignoré."]);
  });

  it("produit une configuration Triaina valide", () => {
    const { yaml, notes } = convertPagesCms(PAGES_YML, "Hôtel Démo");
    const result = parseConfig(yaml);
    expect(result.ok ? [] : result.issues).toEqual([]);
    expect(notes).toEqual([]);
    if (!result.ok) return;
    const pages = result.config.content[0]!;
    expect(pages).toMatchObject({ name: "pages-fr", type: "collection", format: "json", label_field: "page", create: false, delete: false });
    expect(pages.view).toMatchObject({ columns: ["page", "url"], sort: "url" });
    const textes = pages.fields.find((f) => f.name === "textes");
    expect(textes).toMatchObject({ type: "list", summary: "{fields.zone} · {fields.type}", collapsed: true });
    if (textes?.type === "list" && textes.item.type === "object") {
      expect(textes.item.fields.find((f) => f.name === "texte")).toMatchObject({ type: "richtext", format: "html" });
      expect(textes.item.fields.find((f) => f.name === "id")?.hidden).toBe(true);
    }
    const reglages = result.config.content[2]!;
    expect(reglages.fields[0]).toMatchObject({ type: "list", item: { type: "image" } });
    expect(reglages.fields[1]).toMatchObject({ pattern: "^[+0-9 ]+$" });
    expect(result.config.media).toMatchObject({ dir: "site/assets/medias", public_path: "/assets/medias" });
  });

  it("active l'aperçu visuel quand le site généré est versionné", () => {
    const { yaml, notes } = convertPagesCms(PAGES_YML, "Hôtel Démo", { builtSiteDir: "site" });
    const result = parseConfig(yaml);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.config.preview).toMatchObject({ dir: "site" });
    expect(result.config.content[0]!.preview).toBe("{url}");
    expect(result.config.content[2]!.preview).toBeUndefined();
    expect(notes.at(-1)).toContain("Aperçu visuel activé");
  });

  it("regroupe les entrées par langue en une entrée multilingue", () => {
    const multi = `
media: { input: site/assets/medias, output: /assets/medias }
content:
  - name: pages-fr
    label: "Pages — Français"
    type: collection
    path: content/pages/fr
    format: json
    fields: [{ name: page, type: string }]
  - name: pages-en
    label: "Pages — English"
    type: collection
    path: content/pages/en
    format: json
    fields: [{ name: page, type: string }]
  - name: commun-fr
    label: "Menu — Français"
    type: file
    path: content/commun/fr.json
    format: json
    fields: [{ name: menu, type: string }]
  - name: commun-en
    label: "Menu — English"
    type: file
    path: content/commun/en.json
    format: json
    fields: [{ name: menu, type: string }]
  - name: reglages
    type: file
    path: content/reglages.json
    format: json
    fields: [{ name: tel, type: string }]
`;
    const { yaml } = convertPagesCms(multi, "Démo");
    const result = parseConfig(yaml);
    expect(result.ok ? [] : result.issues).toEqual([]);
    if (!result.ok) return;
    expect(result.config.site.locales).toEqual(["fr", "en"]);
    expect(result.config.content.map((e) => [e.name, e.label, e.path, e.localized])).toEqual([
      ["pages", "Pages", "content/pages/{locale}", true],
      ["commun", "Menu", "content/commun/{locale}.json", true],
      ["reglages", "Reglages", "content/reglages.json", false],
    ]);
  });
});
