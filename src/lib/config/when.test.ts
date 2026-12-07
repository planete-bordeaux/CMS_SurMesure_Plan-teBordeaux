import { describe, expect, it } from "vitest";
import { parseConfig } from "./parse";
import { shownFields } from "./when";
import { validateValues } from "@/lib/content/validate";
import type { Field } from "./schema";

const CONFIG = `site:
  name: Lodge
media: { dir: public/medias, public_path: /assets/medias }
content:
  - name: accueil
    type: file
    path: content/accueil.json
    fields:
      - name: contenu
        type: list
        item:
          type: object
          fields:
            - name: type
              type: select
              options: [titre, texte, image]
            - { name: texte, type: text, required: true, when: { type: [titre, texte] } }
            - { name: image, type: image, when: { type: image } }
`;

describe("champs conditionnels (when) : blocs de contenu", () => {
  it("se lisent dans la config et s'affichent selon le type du bloc", () => {
    const result = parseConfig(CONFIG);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const item = (result.config.content[0]!.fields[0] as Extract<Field, { type: "list" }>).item as Extract<Field, { type: "object" }>;
    expect(item.fields[2]!.when).toEqual({ type: ["image"] });
    expect(shownFields(item.fields, { type: "texte" }).map((f) => f.name)).toEqual(["type", "texte"]);
    expect(shownFields(item.fields, { type: "image" }).map((f) => f.name)).toEqual(["type", "image"]);
  });

  it("un champ obligatoire n'est exigé que s'il est affiché", () => {
    const result = parseConfig(CONFIG);
    if (!result.ok) throw new Error("config");
    const fields = result.config.content[0]!.fields;
    expect(validateValues({ contenu: [{ type: "image", image: "/a.webp" }] }, fields)).toEqual({ ok: true });
    expect(validateValues({ contenu: [{ type: "texte", texte: "" }] }, fields)).toMatchObject({ ok: false, errors: { "contenu.0.texte": expect.any(String) } });
  });

  it("refuse une forme invalide", () => {
    expect(parseConfig(CONFIG.replace("when: { type: image }", "when: image")).ok).toBe(false);
  });
});
