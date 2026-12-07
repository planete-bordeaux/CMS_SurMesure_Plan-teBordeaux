import { describe, expect, it } from "vitest";
import { previewOriginFor } from "./origin";

describe("origine de l'aperçu", () => {
  it("sépare l'aperçu du CMS en local (127.0.0.1 ≠ localhost)", () => {
    expect(previewOriginFor("http://localhost:3000")).toBe("http://127.0.0.1:3000");
  });
  it("utilise l'origine dédiée si elle est configurée", () => {
    expect(previewOriginFor("https://cms.triaina.fr", "https://apercu.cms.triaina.fr/")).toBe("https://apercu.cms.triaina.fr");
  });
  it("reste sur l'origine du CMS sinon (document isolé en origine opaque)", () => {
    expect(previewOriginFor("https://cms.triaina.fr")).toBe("https://cms.triaina.fr");
  });
});
