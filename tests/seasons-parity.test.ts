import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as ts from "@/lib/seasons/resolve";
import * as tsVariants from "@/lib/seasons/variants";

/**
 * Le module JavaScript fourni aux sites (demo-site/seasons.mjs) et le module TypeScript du CMS
 * doivent donner exactement les mêmes résultats : c'est le contrat entre le CMS et les sites.
 */

type Reference = {
  activeSeason: (cal: ts.SeasonCalendar, now?: Date) => ts.ActiveSeason;
  resolveContent: (doc: Record<string, unknown>, o: { season?: string | null; seasonIds: string[]; defaultDoc?: Record<string, unknown> | null }) => ts.ActiveSeason extends never ? never : { data: unknown; season: string | null; independent: boolean };
  mergeInherit: (a: unknown, b: unknown) => unknown;
  isEmptyValue: (v: unknown) => boolean;
  seasonalPage: typeof tsVariants.seasonalPage;
  indexablePaths: typeof tsVariants.indexablePaths;
};

const calendars: ts.SeasonCalendar[] = [
  { timezone: "Europe/Paris", mode: "auto", default: "hiver", periods: [{ season: "hiver", from: "12-01", to: "04-15" }, { season: "ete", from: "04-16", to: "11-30" }] },
  { timezone: "America/Martinique", mode: "forced", forced: { season: "ete", until: "2026-10-15" }, default: "hiver", periods: [{ season: "hiver", from: "12-01", to: "04-15" }, { season: "ete", from: "2027-06-12", to: "2027-09-19" }] },
  { mode: "auto", default: "b", periods: [{ season: "a", from: "03-21", to: "06-20" }, { season: "c", from: "06-21", to: "09-22" }] },
  { mode: "forced", forced: { season: "a" }, default: "b", periods: [] },
];

const docs = [
  { titre: "Ski", hero: { image: "/a.webp", accroche: "x" }, l: [1, 2], ete: { hero: { image: "", accroche: "y" }, l: [], carte: { hidden: true }, independent: true }, carte: { a: 1 } },
  { seasons: ["hiver"], titre: "Ski", ete: { titre: "Rando" } },
  { titre: "", image: "", ete: { titre: "Été" } },
];

describe("module de référence des sites (JS) = module du CMS (TS)", async () => {
  const js = (await import(pathToFileURL(join(process.cwd(), "demo-site/seasons.mjs")).href)) as unknown as Reference;

  it("calcule la même saison active, jour par jour et à l'heure près", () => {
    let checked = 0;
    for (const cal of calendars) {
      for (let hours = 0; hours < 24 * 800; hours += 7) {
        const now = new Date(Date.UTC(2026, 8, 1) + hours * 3_600_000);
        expect(js.activeSeason(cal, now), `${now.toISOString()} ${JSON.stringify(cal.mode)}`).toEqual(ts.activeSeason(cal, now));
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(10000);
  });

  it("fusionne les contenus de la même façon (saison, langue, masquage)", () => {
    for (const doc of docs) {
      for (const season of [null, "hiver", "ete", "inconnue"]) {
        for (const defaultDoc of [null, docs[0]!]) {
          const options = { season, seasonIds: ["hiver", "ete"], defaultDoc };
          expect(js.resolveContent(doc, options), JSON.stringify({ doc, season })).toEqual(tsVariants.resolveContent(doc, options));
        }
      }
    }
  });

  it("partage la même définition du vide", () => {
    for (const v of [undefined, null, "", [], {}, { a: "" }, { a: [] }, 0, false, "x", [0], { a: 0 }]) {
      expect(js.isEmptyValue(v)).toBe(tsVariants.isEmptyValue(v));
    }
  });

  it("calcule les mêmes adresses et canonical (page principale, saisons, sitemap)", () => {
    const pages = [...docs, { titre: "x", ete: { independent: true } }, { titre: "x", hiver: { independent: true }, ete: { independent: false } }];
    for (const doc of pages) {
      for (const defaultDoc of [null, pages[3]!]) {
        for (const mainPage of ["season", "neutral"] as const) {
          for (const active of [null, "hiver", "ete", "inconnue"]) {
            for (const url of ["/", "/fr/restaurant/", "en/rooms"]) {
              const options = { url, active, seasonIds: ["hiver", "ete"], defaultDoc, mainPage, independentPath: url === "/" ? "/{season}{url}" : "/saison-{season}{url}" };
              for (const view of [null, "hiver", "ete", "inconnue"]) {
                expect(js.seasonalPage(doc, { ...options, view }), JSON.stringify({ doc, options, view })).toEqual(tsVariants.seasonalPage(doc, { ...options, view }));
              }
              expect(js.indexablePaths(doc, options)).toEqual(tsVariants.indexablePaths(doc, options));
            }
          }
        }
      }
    }
  });
});
