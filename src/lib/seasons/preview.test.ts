import { describe, expect, it } from "vitest";
import { independentPagePath, seasonPreviewSrc } from "./preview";

const src = "http://localhost:3000/apercu/tok/fr/accueil";

describe("seasonPreviewSrc", () => {
  it("ajoute ?_season= par défaut", () => {
    expect(seasonPreviewSrc(src, undefined, "ete")).toBe(`${src}?_season=ete`);
  });
  it("applique le modèle du site", () => {
    expect(seasonPreviewSrc(src, "{url}?saison={season}&l={locale}", "hiver", "fr")).toBe(`${src}?saison=hiver&l=fr`);
  });
  it("ne quitte jamais la page du CMS", () => {
    expect(seasonPreviewSrc(src, "https://autre.example/{season}", "ete")).toBe(src);
  });
});

describe("independentPagePath", () => {
  it("préfixe la page par la saison", () => {
    expect(independentPagePath("/{season}{url}", "hiver", "/fr/")).toBe("/hiver/fr/");
    expect(independentPagePath("/{season}{url}", "hiver", "/")).toBe("/hiver/");
    expect(independentPagePath("{url}/{season}", "ete", "/fr")).toBe("/fr/ete");
  });
});
