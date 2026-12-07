import { describe, expect, it } from "vitest";
import { parseConfig } from "./parse";
import { matchPath } from "./paths";

const BASE = `site:
  name: Hôtel
  locales: [fr, en]
  default_locale: fr
content:
  - name: pages
    type: collection
    path: content/pages/{locale}
    format: json
    fields:
      - { name: titre, type: string }
`;

const withSeasons = (extra = "") =>
  `${BASE.replace("content:", `seasons:\n  list:\n    - { id: hiver, label: Hiver }\n    - { id: ete, label: Été, color: "#d9a441" }\n${extra}content:`)}`;

const messages = (source: string) => {
  const result = parseConfig(source);
  return [...(result.ok ? [] : result.issues), ...(result.ok ? result.warnings : result.warnings)].map((i) => i.message).join("\n");
};

describe("config : module Saisons", () => {
  it("un site sans bloc seasons garde exactement sa config d'avant", () => {
    const result = parseConfig(BASE);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.config.seasons).toBeUndefined();
    expect(result.config.site.locale_fallback).toBe(false);
    expect(result.config.content[0]!.seasonal).toBe(false);
  });

  it("adresse d'une version indépendante : défaut « /{season}{url} », variables vérifiées", () => {
    const ok = parseConfig(withSeasons().replace("    fields:", "    seasonal: true\n    fields:"));
    if (ok.ok) expect(ok.config.seasons?.independentPath).toBe("/{season}{url}");
    expect(messages(withSeasons("  independent_path: /{saison}{url}\n"))).toContain("« {saison} » n'est pas reconnu");
    expect(messages(withSeasons("  independent_path: /fr/\n"))).toContain("doit contenir {season}");
  });

  it("main_page : la saison en cours par défaut, « neutral » possible au niveau du site et par contenu", () => {
    const seasonal = (extra = "", entry = "") => withSeasons(extra).replace("    fields:", `    seasonal: true\n${entry}    fields:`);
    const byDefault = parseConfig(seasonal());
    expect(byDefault.ok && byDefault.config.seasons?.mainPage).toBe("season");
    expect(byDefault.ok && byDefault.config.content[0]!.mainPage).toBeUndefined();
    const neutral = parseConfig(seasonal("  main_page: neutral\n", "    main_page: season\n"));
    expect(neutral.ok && neutral.config.seasons?.mainPage).toBe("neutral");
    expect(neutral.ok && neutral.config.content[0]!.mainPage).toBe("season");
    expect(messages(seasonal("  main_page: hiver\n"))).toContain("« main_page » doit valoir season");
    expect(messages(withSeasons().replace("    fields:", "    main_page: neutral\n    fields:"))).toContain("ne sert qu'à un contenu saisonnier");
    // Neutre sans adresses par saison : les variantes ne s'afficheraient nulle part.
    expect(messages(seasonal("  main_page: neutral\n"))).toContain("n'auraient aucune adresse");
    expect(messages(seasonal("", "    main_page: neutral\n"))).toContain("n'auraient aucune adresse");
    expect(messages(seasonal("  seo: true\n  main_page: neutral\n"))).not.toContain("n'auraient aucune adresse");
  });

  it("lit le bloc seasons avec ses valeurs par défaut (fichier, fuseau, couleurs)", () => {
    const result = parseConfig(withSeasons().replace("    fields:", "    seasonal: true\n    fields:"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.config.seasons).toMatchObject({
      file: "content/saisons.json",
      timezone: "Europe/Paris",
      seo: false,
      list: [{ id: "hiver", label: "Hiver", color: "#7f9db4" }, { id: "ete", label: "Été", color: "#d9a441" }],
    });
    expect(result.config.content[0]!.seasonal).toBe(true);
    expect(matchPath(result.config, "content/saisons.json")).toEqual({ kind: "seasons" });
    expect(matchPath({ ...result.config, seasons: undefined }, "content/saisons.json")).toBeNull();
  });

  it("refuse seasonal: true sans bloc seasons", () => {
    expect(messages(BASE.replace("    fields:", "    seasonal: true\n    fields:"))).toContain("exige le bloc « seasons »");
  });

  it("exige au moins deux saisons, des ids valides et uniques", () => {
    expect(messages(BASE.replace("content:", "seasons:\n  list:\n    - { id: hiver, label: Hiver }\ncontent:"))).toContain("au moins 2 saisons");
    expect(messages(withSeasons().replace("id: ete", "id: Été!"))).toContain("Identifiant de saison invalide");
    expect(messages(withSeasons().replace("id: ete", "id: hiver"))).toContain("« hiver » est déclarée deux fois");
    expect(messages(withSeasons().replace("id: ete", "id: seasons"))).toContain("nom réservé");
  });

  it("vérifie fichier, fuseau et adresse d'aperçu, avec suggestion pour les clés inconnues", () => {
    const text = messages(withSeasons("  file: ../saisons.txt\n  timezone: Mars/Olympus\n  preview: '{url}?s={saison}'\n  sei: true\n"));
    expect(text).toContain("Les segments « .. »");
    expect(text).toContain("Fuseau horaire inconnu");
    expect(text).toContain("« {saison} » n'est pas reconnu");
    expect(text).toMatch(/sei.*seo/s);
  });

  it("refuse un champ qui porte le nom d'une saison ou une clé réservée", () => {
    const src = withSeasons().replace("    fields:", "    seasonal: true\n    fields:").replace("{ name: titre, type: string }", "{ name: ete, type: string }\n      - { name: independent, type: string }");
    const text = messages(src);
    expect(text).toContain("porte le nom d'une saison");
    expect(text).toContain("« independent » est un nom réservé");
  });

  it("réserve hidden et hiddenFields dans les objets d'un contenu saisonnier, pas ailleurs", () => {
    const obj = "{ name: hero, type: object, fields: [{ name: hidden, type: boolean }] }";
    const seasonal = withSeasons().replace("    fields:", "    seasonal: true\n    fields:").replace("{ name: titre, type: string }", obj);
    expect(messages(seasonal)).toContain("« hidden » est un nom réservé");
    expect(messages(withSeasons().replace("{ name: titre, type: string }", obj))).not.toContain("réservé");
  });

  it("avertit si aucun contenu n'est saisonnier, et si locale_fallback n'a pas d'effet", () => {
    expect(messages(withSeasons())).toContain("Aucun contenu n'est saisonnier");
    expect(messages(BASE.replace("  locales: [fr, en]", "  locales: [fr]").replace("default_locale: fr", "default_locale: fr\n  locale_fallback: true"))).toContain("au moins deux langues");
  });

  it("lit locale_fallback", () => {
    const result = parseConfig(BASE.replace("default_locale: fr", "default_locale: fr\n  locale_fallback: true"));
    expect(result.ok && result.config.site.locale_fallback).toBe(true);
  });
});

describe("config : champ lien à téléverser", () => {
  const field = (line: string) => parseConfig(BASE.replace("{ name: titre, type: string }", line));
  it("accepte upload et accept sur un champ string ou url", () => {
    const result = field("{ name: lien, type: string, upload: true, accept: [pdf] }");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.config.content[0]!.fields[0]).toMatchObject({ type: "string", upload: true, accept: ["pdf"] });
  });
  it("ne change rien pour un champ string ordinaire", () => {
    const result = field("{ name: titre, type: string }");
    if (result.ok) expect(result.config.content[0]!.fields[0]).not.toHaveProperty("upload");
  });
});

describe("config : groupes de navigation", () => {
  it("lit `group` (normalisé) et reste absent sinon", () => {
    const withGroup = parseConfig(BASE.replace("    format: json\n", "    format: json\n    group: Français/Pages\n"));
    expect(withGroup.ok).toBe(true);
    if (withGroup.ok) expect(withGroup.config.content[0]!.group).toBe("Français / Pages");
    const without = parseConfig(BASE);
    if (without.ok) expect(without.config.content[0]).not.toHaveProperty("group");
  });
});
