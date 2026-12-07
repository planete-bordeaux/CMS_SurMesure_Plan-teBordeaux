import { describe, expect, it } from "vitest";
import { parseConfig, suggest } from "./parse";

const BRIEF_EXAMPLE = `site:
  name: Hôtel Démo
  url: https://www.hotel-demo.fr
  preview_url: https://hotel-demo.pages.dev
  locales: [fr, en]
media:
  dir: site/assets/medias        # dossier dans le dépôt
  public_path: /assets/medias    # chemin écrit dans le contenu
  max_size_mb: 10
content:
  - name: pages
    label: Pages
    type: collection
    path: content/pages/{locale}   # un dossier par langue
    format: json
    label_field: page
    create: false
    delete: false
    fields:
      - { name: page, label: Page, type: string, readonly: true }
      - name: seo
        label: SEO
        type: object
        fields:
          - { name: title, label: Balise title, type: seo_title }
          - { name: description, label: Meta description, type: seo_description }
          - { name: og_image, label: Image de partage, type: image }
      - name: textes
        label: Textes
        type: list
        item:
          type: object
          fields:
            - { name: zone, label: Emplacement, type: string, readonly: true }
            - { name: texte, label: Texte, type: richtext }
  - name: reglages
    label: Coordonnées et réglages
    type: file
    path: content/reglages.json
    format: json
    fields:
      - { name: telephone, label: Téléphone, type: string }
      - { name: email, label: E-mail, type: email }
`;

function errorsOf(source: string) {
  const result = parseConfig(source);
  if (result.ok) throw new Error("La config aurait dû être refusée");
  return result.issues;
}

describe("parseConfig", () => {
  it("accepte l'exemple du brief et normalise les valeurs par défaut", () => {
    const result = parseConfig(BRIEF_EXAMPLE);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { config } = result;
    expect(config.site.locales).toEqual(["fr", "en"]);
    expect(config.site.default_locale).toBe("fr");
    expect(config.media).toMatchObject({ dir: "site/assets/medias", public_path: "/assets/medias", max_size_mb: 10 });
    const pages = config.content[0]!;
    expect(pages).toMatchObject({ name: "pages", type: "collection", localized: true, format: "json", label_field: "page" });
    expect(pages.view.columns).toEqual(["page"]);
    const textes = pages.fields.find((f) => f.name === "textes");
    expect(textes?.type).toBe("list");
    if (textes?.type === "list") {
      expect(textes.item.type).toBe("object");
      expect(textes.collapsed).toBe(true);
    }
    const reglages = config.content[1]!;
    expect(reglages).toMatchObject({ type: "file", localized: false, create: false });
    expect(result.warnings).toEqual([]);
  });

  it("accepte la position d'un bouton dans un bloc de colonne (8 niveaux), refuse au-delà", () => {
    // colonnes › colonne_1 › bloc › boutons › bouton › decalage › x
    const source = (x: string) => `site: { name: Test }
content:
  - name: page
    type: file
    path: content/page.json
    fields:
      - name: colonnes
        type: object
        fields:
          - name: colonne_1
            type: list
            item:
              type: object
              fields:
                - name: boutons
                  type: list
                  item:
                    type: object
                    fields:
                      - { name: texte, type: string }
                      - { name: decalage, type: object, fields: [${x}, { name: y, type: number }] }
`;
    expect(parseConfig(source("{ name: x, type: number }")).ok).toBe(true);
    const issues = errorsOf(source("{ name: x, type: object, fields: [{ name: a, type: object, fields: [{ name: b, type: number }] }] }"));
    expect(issues.some((issue) => issue.message.includes("8 maximum"))).toBe(true);
  });

  it("signale un type inconnu avec la ligne et une suggestion", () => {
    const issues = errorsOf(BRIEF_EXAMPLE.replace("type: seo_title", "type: seo_titel"));
    expect(issues).toHaveLength(1);
    expect(issues[0]!.message).toContain("Type de champ inconnu « seo_titel »");
    expect(issues[0]!.message).toContain("Vouliez-vous dire « seo_title »");
    expect(issues[0]!.line).toBe(25);
    expect(issues[0]!.where).toBe("content › pages › seo › title › type");
  });

  it("reconnaît les synonymes de Pages CMS", () => {
    const issues = errorsOf(BRIEF_EXAMPLE.replace("type: richtext", "type: rich-text"));
    expect(issues[0]!.message).toContain("Vouliez-vous dire « richtext »");
  });

  it("transforme les clés inconnues en avertissements avec suggestion", () => {
    const result = parseConfig(BRIEF_EXAMPLE.replace("    label: Pages\n", "    lable: Pages\n"));
    expect(result.ok).toBe(true);
    expect(result.warnings[0]!.message).toContain("Clé inconnue « lable »");
    expect(result.warnings[0]!.message).toContain("« label »");
    expect(result.warnings[0]!.line).toBe(12);
  });

  it("exige les clés obligatoires", () => {
    const issues = errorsOf("site:\n  url: https://x.fr\ncontent: []\n");
    const messages = issues.map((i) => i.message).join("\n");
    expect(messages).toContain("site.name");
    expect(messages).toContain("Déclarez au moins un contenu");
  });

  it("refuse {locale} sans langues déclarées", () => {
    const issues = errorsOf(BRIEF_EXAMPLE.replace("  locales: [fr, en]\n", ""));
    expect(issues.some((i) => i.message.includes("site.locales"))).toBe(true);
  });

  it("refuse les chemins dangereux", () => {
    for (const path of ["../secrets", "/etc/passwd", ".github/workflows", ".git/config", "content\\\\pages"]) {
      const issues = errorsOf(BRIEF_EXAMPLE.replace("content/reglages.json", path));
      expect(issues.length, path).toBeGreaterThan(0);
    }
  });

  it("vérifie label_field, colonnes et doublons", () => {
    const issues = errorsOf(
      BRIEF_EXAMPLE.replace("label_field: page", "label_field: pag\n    view: { columns: [seo.titre] }").replace(
        "- { name: email, label: E-mail, type: email }",
        "- { name: telephone, type: string }",
      ),
    );
    const messages = issues.map((i) => i.message);
    expect(messages.some((m) => m.includes("« pag »") && m.includes("« page »"))).toBe(true);
    expect(messages.some((m) => m.includes("seo.titre"))).toBe(true);
    expect(messages.some((m) => m.includes("déclaré deux fois"))).toBe(true);
  });

  it("exige une section media si un champ image existe", () => {
    const withoutMedia = BRIEF_EXAMPLE.replace(/media:\n(  .*\n){3}/, "");
    const issues = errorsOf(withoutMedia);
    expect(issues.some((i) => i.message.includes("section « media »"))).toBe(true);
  });

  it("rapporte les erreurs de syntaxe YAML en français", () => {
    const issues = errorsOf("site:\n  name: [Hôtel\ncontent: x");
    expect(issues[0]!.message).toMatch(/^Syntaxe YAML invalide/);
    expect(issues[0]!.line).toBeGreaterThan(0);
  });

  it("vérifie la cohérence format / extension d'un fichier", () => {
    const issues = errorsOf(BRIEF_EXAMPLE.replace("path: content/reglages.json\n    format: json", "path: content/reglages.json\n    format: yaml"));
    expect(issues[0]!.message).toContain("ne correspond pas à l'extension");
  });

  it("lit les réglages de l'aperçu visuel et vérifie les gabarits d'adresse", () => {
    const withPreview = BRIEF_EXAMPLE.replace("content:\n", "preview:\n  dir: site/\ncontent:\n").replace(
      "    delete: false\n    fields:",
      "    delete: false\n    preview: /{locale}/{fields.page}\n    fields:",
    );
    const ok = parseConfig(withPreview);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.config.preview).toEqual({ dir: "site", url: undefined });
      expect(ok.config.content[0]!.preview).toBe("/{locale}/{fields.page}");
    }

    const bad = parseConfig(withPreview.replace("preview:\n  dir: site/", "preview:\n  dir: ../site").replace("{fields.page}", "{fields.pgae}"));
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      const messages = bad.issues.map((i) => i.message).join("\n");
      expect(messages).toContain("« .. »");
      expect(messages).toMatch(/« \{pgae\} » ne correspond à aucun champ.*page/);
    }
  });

  it("propose des suggestions raisonnables", () => {
    expect(suggest("colection", ["collection", "file"])).toBe("collection");
    expect(suggest("zzz", ["collection", "file"])).toBeUndefined();
  });
});
