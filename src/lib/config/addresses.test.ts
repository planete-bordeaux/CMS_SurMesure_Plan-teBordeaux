import { describe, expect, it } from "vitest";
import { addressOverride, siteAddresses } from "./addresses";

describe("adresses d'un site", () => {
  const config = { site: { name: "Beef Lodge", url: "https://www.beef-lodge.fr/", preview_url: "https://beeflodges-production.up.railway.app", locales: [], locale_fallback: false } };

  it("une simple copie (faite à la connexion) suit la configuration quand le dépôt change", () => {
    const stale = { url: "https://beef-lodge.up.railway.app", previewUrl: "https://beef-lodge.up.railway.app" };
    expect(siteAddresses(config, stale)).toMatchObject({
      url: "https://www.beef-lodge.fr",
      previewUrl: "https://beeflodges-production.up.railway.app",
      previewSource: "config",
    });
  });

  it("une adresse saisie dans le CMS remplace celle de la configuration", () => {
    const manual = { url: null, previewUrl: "http://localhost:4400", previewUrlOverride: true };
    expect(siteAddresses(config, manual)).toMatchObject({ url: "https://www.beef-lodge.fr", previewUrl: "http://localhost:4400", previewSource: "settings" });
  });

  it("sans adresse dans la configuration, celle du CMS sert", () => {
    const bare = { site: { name: "X", locales: [], locale_fallback: false } };
    expect(siteAddresses(bare, { url: "https://www.x.fr/", previewUrl: null })).toMatchObject({ url: "https://www.x.fr", previewUrl: null, configured: { url: null, previewUrl: null } });
  });

  it("saisie : vide ou identique à la configuration = on la suit ; autre adresse = elle la remplace", () => {
    expect(addressOverride("", "https://a.fr")).toEqual({ value: "https://a.fr", override: false });
    expect(addressOverride("https://a.fr/", "https://a.fr")).toEqual({ value: "https://a.fr", override: false });
    expect(addressOverride("https://b.fr", "https://a.fr")).toEqual({ value: "https://b.fr", override: true });
    expect(addressOverride("https://b.fr", null)).toEqual({ value: "https://b.fr", override: false });
  });
});
