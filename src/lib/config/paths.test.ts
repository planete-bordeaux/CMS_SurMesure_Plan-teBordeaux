import { describe, expect, it } from "vitest";
import { parseConfig } from "./parse";
import { checkRelativePath, entryFilePath, matchPath, mediaPublicPath, mediaRepoPath } from "./paths";
import type { SiteConfig } from "./schema";

const config = (() => {
  const result = parseConfig(`site: { name: Démo, locales: [fr, en] }
media: { dir: site/assets/medias, public_path: /assets/medias }
content:
  - { name: pages, type: collection, path: "content/pages/{locale}", fields: [{ name: page, type: string }] }
  - { name: chambres, type: collection, path: content/chambres, format: md, fields: [{ name: titre, type: string }] }
  - { name: commun, type: file, path: "content/commun/{locale}.json", fields: [{ name: menu, type: string }] }
  - { name: reglages, type: file, path: content/reglages.json, fields: [{ name: tel, type: string }] }
`);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.config as SiteConfig;
})();

describe("chemins", () => {
  it("refuse les chemins dangereux", () => {
    for (const path of ["../x", "a/../b", "/abs", "C:/x", "a\\b", ".git/HEAD", ".github/workflows/x.yml", ".GIT/config", "a\0b", "./a"]) {
      expect(checkRelativePath(path), path).toBeDefined();
    }
    expect(checkRelativePath("content/pages/fr/accueil.json")).toBeUndefined();
  });

  it("construit les chemins des entrées", () => {
    const [pages, chambres, commun, reglages] = config.content;
    expect(entryFilePath(pages!, { locale: "fr", slug: "accueil" })).toBe("content/pages/fr/accueil.json");
    expect(entryFilePath(chambres!, { slug: "suite" })).toBe("content/chambres/suite.md");
    expect(entryFilePath(commun!, { locale: "en" })).toBe("content/commun/en.json");
    expect(entryFilePath(reglages!)).toBe("content/reglages.json");
    expect(() => entryFilePath(pages!, { locale: "fr", slug: "../x" })).toThrow();
  });

  it("reconnaît les chemins déclarés et rien d'autre", () => {
    expect(matchPath(config, "content/pages/fr/accueil.json")).toMatchObject({ kind: "entry", locale: "fr", slug: "accueil" });
    expect(matchPath(config, "content/pages/de/accueil.json")).toBeNull();
    expect(matchPath(config, "content/pages/fr/sous/accueil.json")).toBeNull();
    expect(matchPath(config, "content/pages/fr/accueil.md")).toBeNull();
    expect(matchPath(config, "content/chambres/suite.md")).toMatchObject({ kind: "entry", slug: "suite" });
    expect(matchPath(config, "content/commun/en.json")).toMatchObject({ kind: "entry", locale: "en" });
    expect(matchPath(config, "content/reglages.json")).toMatchObject({ kind: "entry" });
    expect(matchPath(config, "site/assets/medias/lac.webp")).toMatchObject({ kind: "media", relative: "lac.webp" });
    expect(matchPath(config, "site/assets/medias/script.js")).toBeNull();
    expect(matchPath(config, "site/assets/medias/.env")).toBeNull();
    expect(matchPath(config, "triaina.config.yml")).toEqual({ kind: "config" });
    expect(matchPath(config, "package.json")).toBeNull();
  });

  it("convertit chemins publics et chemins du dépôt", () => {
    expect(mediaPublicPath(config, "site/assets/medias/lac.webp")).toBe("/assets/medias/lac.webp");
    expect(mediaRepoPath(config, "/assets/medias/lac%20bleu.webp?v=2")).toBe("site/assets/medias/lac bleu.webp");
    expect(mediaRepoPath(config, "/autre/lac.webp")).toBeNull();
  });
});
