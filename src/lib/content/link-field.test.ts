import { describe, expect, it } from "vitest";
import type { Field } from "@/lib/config/schema";
import { acceptsUpload } from "./link-field";

const base = { label: "x", required: false, readonly: false, hidden: false } as const;
const f = (name: string, type: string, extra: object = {}) => ({ ...base, name, type, ...extra }) as Field;

describe("acceptsUpload", () => {
  it("proposé aux champs url et aux champs nommés lien / link / href", () => {
    expect(acceptsUpload(f("site", "url"))).toBe(true);
    expect(acceptsUpload(f("lien", "string"))).toBe(true);
    expect(acceptsUpload(f("cta_link", "string"))).toBe(true);
    expect(acceptsUpload(f("bouton-href", "string"))).toBe(true);
  });
  it("pas aux autres champs texte, sauf demande explicite", () => {
    expect(acceptsUpload(f("titre", "string"))).toBe(false);
    expect(acceptsUpload(f("publication", "string"))).toBe(false);
    expect(acceptsUpload(f("menu", "string", { upload: true }))).toBe(true);
    expect(acceptsUpload(f("lien", "string", { upload: false }))).toBe(false);
    expect(acceptsUpload(f("lien", "email"))).toBe(false);
  });
  it("pas aux champs qui portent le texte ou le libellé d'un lien", () => {
    for (const name of [
      "lien_texte",
      "lien_texte_2",
      "lien_texte_4",
      "link_text",
      "linkText",
      "url_label",
      "cta-link-title",
      "titre_lien",
      "lien_libelle",
      "lien_libellé",
      "texte_du_lien",
    ]) {
      expect(acceptsUpload(f(name, "string")), name).toBe(false);
    }
  });
  it("les adresses numérotées ou en camelCase restent des liens", () => {
    expect(acceptsUpload(f("lien_2", "string"))).toBe(true);
    expect(acceptsUpload(f("lien_6", "string"))).toBe(true);
    expect(acceptsUpload(f("menuUrl", "string"))).toBe(true);
    expect(acceptsUpload(f("ctaHref", "string"))).toBe(true);
    // « liens », « linkedin » : pas le mot lien / link seul
    expect(acceptsUpload(f("liens", "string"))).toBe(false);
    expect(acceptsUpload(f("linkedin", "string"))).toBe(false);
  });
  it("le réglage explicite et le type url restent prioritaires sur le nom", () => {
    expect(acceptsUpload(f("lien_texte", "string", { upload: true }))).toBe(true);
    expect(acceptsUpload(f("lien_texte", "url"))).toBe(true);
    expect(acceptsUpload(f("lien_texte", "url", { upload: false }))).toBe(false);
  });
});
