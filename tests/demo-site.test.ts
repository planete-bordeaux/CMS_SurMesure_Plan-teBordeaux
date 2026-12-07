import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { parseConfig } from "@/lib/config/parse";
import { matchPath } from "@/lib/config/paths";
import { parseContent, serializeContent } from "@/lib/content/document";
import { computeOperations, projectValues } from "@/lib/content/values";
import { validateValues } from "@/lib/content/validate";
import { expandSeasonFields } from "@/lib/seasons/fields";
import { normalizeCalendar, validateCalendar } from "@/lib/seasons/resolve";

const ROOT = join(process.cwd(), "demo-site");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

describe("site de démonstration", () => {
  const result = parseConfig(readFileSync(join(ROOT, "triaina.config.yml"), "utf8"));

  it("a une configuration valide, sans avertissement", () => {
    expect(result.ok ? result.warnings : result.issues).toEqual([]);
  });

  const files = walk(join(ROOT, "content")).map((p) => relative(ROOT, p));

  it.each(files)("%s est déclaré, valide et relu à l'identique", (path) => {
    if (!result.ok) throw new Error("config invalide");
    const match = matchPath(result.config, path);
    const text = readFileSync(join(ROOT, path), "utf8");
    if (match?.kind === "seasons") {
      // Calendrier des saisons : valide au regard de la liste des saisons du site.
      const seasons = result.config.seasons!;
      const report = validateCalendar(normalizeCalendar(JSON.parse(text), { default: seasons.list[0]!.id }), seasons.list.map((s) => s.id), new Date("2026-09-29"));
      expect(report).toEqual({ errors: [], warnings: [] });
      return;
    }
    expect(match?.kind).toBe("entry");
    if (match?.kind !== "entry") return;
    const parsed = parseContent(text, match.entry.format);
    // Contenu saisonnier : les couches de chaque saison sont validées et relues avec le reste.
    const fields = match.entry.seasonal ? expandSeasonFields(match.entry.fields, result.config.seasons!) : match.entry.fields;
    const values = projectValues(parsed.data, fields);
    const validation = validateValues(values, fields);
    expect(validation.ok ? {} : validation.errors).toEqual({});
    // Réenregistrer sans rien changer ne produit aucune opération ni aucun octet différent.
    const ops = computeOperations(parsed.data, values, fields);
    expect(ops).toEqual([]);
    expect(serializeContent(parsed, ops, text)).toBe(text);
  });

  it("déclare tous les médias", () => {
    if (!result.ok) throw new Error("config invalide");
    for (const path of walk(join(ROOT, "site/assets/medias")).map((p) => relative(ROOT, p))) {
      expect(matchPath(result.config, path)?.kind, path).toBe("media");
    }
  });
});
