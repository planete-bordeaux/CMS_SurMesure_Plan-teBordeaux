import { describe, expect, it } from "vitest";
import {
  activeSeason,
  isIsoDate,
  isMonthDay,
  nextSwitches,
  normalizeCalendar,
  recurringCoverage,
  validateCalendar,
  type SeasonCalendar,
} from "./resolve";

const cal = (extra: Partial<SeasonCalendar> = {}): SeasonCalendar => ({
  timezone: "Europe/Paris",
  mode: "auto",
  default: "hiver",
  periods: [
    { season: "hiver", from: "12-01", to: "04-15" },
    { season: "ete", from: "04-16", to: "11-30" },
  ],
  ...extra,
});
const at = (iso: string) => new Date(`${iso}T12:00:00Z`);

describe("activeSeason", () => {
  it("applique les périodes annuelles, y compris à cheval sur le 31/12", () => {
    expect(activeSeason(cal(), at("2026-07-01"))).toEqual({ season: "ete", reason: "recurring" });
    expect(activeSeason(cal(), at("2026-12-31"))).toEqual({ season: "hiver", reason: "recurring" });
    expect(activeSeason(cal(), at("2027-01-01"))).toEqual({ season: "hiver", reason: "recurring" });
    expect(activeSeason(cal(), at("2026-04-15")).season).toBe("hiver");
    expect(activeSeason(cal(), at("2026-04-16")).season).toBe("ete");
    expect(activeSeason(cal(), at("2026-11-30")).season).toBe("ete");
    expect(activeSeason(cal(), at("2026-12-01")).season).toBe("hiver");
  });

  it("donne la priorité aux périodes datées", () => {
    const c = cal({ periods: [...cal().periods, { season: "hiver", from: "2027-06-12", to: "2027-09-19" }] });
    expect(activeSeason(c, at("2027-07-01"))).toEqual({ season: "hiver", reason: "dated" });
    expect(activeSeason(c, at("2028-07-01")).season).toBe("ete");
  });

  it("retombe sur la saison par défaut hors de toute période", () => {
    const c = cal({ periods: [{ season: "ete", from: "06-01", to: "08-31" }] });
    expect(activeSeason(c, at("2026-02-01"))).toEqual({ season: "hiver", reason: "default" });
  });

  it("force une saison, avec ou sans date de fin (incluse)", () => {
    const forced = cal({ mode: "forced", forced: { season: "ete", until: "2026-10-15" } });
    expect(activeSeason(forced, at("2026-01-10"))).toEqual({ season: "ete", reason: "forced" });
    expect(activeSeason(forced, at("2026-10-15")).reason).toBe("forced");
    expect(activeSeason(forced, at("2026-10-16")).reason).toBe("recurring");
    expect(activeSeason(cal({ mode: "forced", forced: { season: "ete" } }), at("2030-01-01")).season).toBe("ete");
    // Mode automatique : le forçage éventuellement présent dans le fichier est ignoré.
    expect(activeSeason(cal({ mode: "auto", forced: { season: "ete" } }), at("2026-01-10")).season).toBe("hiver");
  });

  it("bascule à minuit heure locale, pas heure UTC", () => {
    // 30/11 à 23h30 à Paris = 22h30 UTC : encore l'été. 23h30 UTC = 00h30 le 1/12 à Paris : l'hiver.
    expect(activeSeason(cal(), new Date("2026-11-30T22:30:00Z")).season).toBe("ete");
    expect(activeSeason(cal(), new Date("2026-11-30T23:30:00Z")).season).toBe("hiver");
    expect(activeSeason(cal({ timezone: "America/Martinique" }), new Date("2026-11-30T23:30:00Z")).season).toBe("ete");
  });

  it("gère quatre saisons", () => {
    const four: SeasonCalendar = {
      default: "hiver",
      periods: [
        { season: "printemps", from: "03-21", to: "06-20" },
        { season: "ete", from: "06-21", to: "09-22" },
        { season: "automne", from: "09-23", to: "12-20" },
        { season: "hiver", from: "12-21", to: "03-20" },
      ],
    };
    expect(["2026-01-15", "2026-04-01", "2026-07-14", "2026-10-31", "2026-12-25"].map((d) => activeSeason(four, at(d)).season)).toEqual([
      "hiver",
      "printemps",
      "ete",
      "automne",
      "hiver",
    ]);
  });
});

describe("nextSwitches", () => {
  it("liste les prochaines bascules, dans l'ordre", () => {
    expect(nextSwitches(cal(), at("2026-09-29"), 3)).toEqual([
      { date: "2026-12-01", from: "ete", to: "hiver", reason: "recurring" },
      { date: "2027-04-16", from: "hiver", to: "ete", reason: "recurring" },
    ]);
  });

  it("compte la fin d'un forçage comme une bascule", () => {
    const c = cal({ mode: "forced", forced: { season: "hiver", until: "2026-10-15" } });
    expect(nextSwitches(c, at("2026-09-29"), 1)).toEqual([{ date: "2026-10-16", from: "hiver", to: "ete", reason: "recurring" }]);
  });

  it("ne renvoie rien si la saison ne change jamais", () => {
    expect(nextSwitches({ default: "ete", periods: [] }, at("2026-09-29"), 3)).toEqual([]);
  });
});

describe("validateCalendar", () => {
  const ids = ["hiver", "ete"];
  const messages = (r: ReturnType<typeof validateCalendar>) => [...r.errors, ...r.warnings].map((i) => i.message).join("\n");

  it("accepte un calendrier complet", () => {
    const report = validateCalendar(cal(), ids, at("2026-09-29"));
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
  });

  it("signale saison inconnue, dates invalides et fuseau inconnu", () => {
    const report = validateCalendar(
      cal({ timezone: "Mars/Olympus", default: "printemps", periods: [{ season: "fantome", from: "13-01", to: "04-15" }, { season: "ete", from: "02-30", to: "2026-05-01" }] }),
      ids,
      at("2026-09-29"),
    );
    const text = messages(report);
    expect(text).toContain("Fuseau horaire inconnu");
    expect(text).toContain("« printemps » n'existe pas");
    expect(text).toContain("« fantome » n'existe pas");
    expect(text).toContain("date de début invalide « 13-01 »");
    expect(text).toContain("date de début invalide « 02-30 »");
  });

  it("détecte les chevauchements entre périodes annuelles et entre périodes datées, pas entre datée et annuelle", () => {
    const annual = validateCalendar(cal({ periods: [{ season: "hiver", from: "12-01", to: "04-20" }, { season: "ete", from: "04-16", to: "11-30" }] }), ids, at("2026-09-29"));
    expect(messages(annual)).toContain("Les périodes 1 et 2 se chevauchent (dès le 16/04)");
    const dated = validateCalendar(
      cal({ periods: [...cal().periods, { season: "ete", from: "2027-06-01", to: "2027-06-30" }, { season: "hiver", from: "2027-06-15", to: "2027-07-10" }] }),
      ids,
      at("2026-09-29"),
    );
    expect(dated.errors.map((e) => e.message)).toEqual(["Les périodes 3 et 4 se chevauchent (dates précises)."]);
  });

  it("avertit des jours non couverts et d'un forçage expiré", () => {
    const report = validateCalendar(
      cal({ periods: [{ season: "hiver", from: "12-01", to: "03-31" }, { season: "ete", from: "05-01", to: "09-30" }], mode: "forced", forced: { season: "ete", until: "2026-09-01" } }),
      ids,
      at("2026-09-29"),
    );
    expect(report.errors).toEqual([]);
    const text = messages(report);
    expect(text).toContain("01/04 → 30/04");
    expect(text).toContain("01/10 → 30/11");
    expect(text).toContain("Le forçage a expiré le 01/09/2026");
  });

  it("exige la saison à forcer et refuse une fin avant le début", () => {
    expect(messages(validateCalendar(cal({ mode: "forced" }), ids, at("2026-09-29")))).toContain("Choisissez la saison à forcer");
    expect(messages(validateCalendar(cal({ periods: [{ season: "ete", from: "2027-09-01", to: "2027-06-01" }] }), ids, at("2026-09-29")))).toContain("la fin précède le début");
  });
});

describe("outils de dates et de fichier", () => {
  it("valide les formats", () => {
    expect(isMonthDay("02-29")).toBe(true);
    expect(isMonthDay("02-30")).toBe(false);
    expect(isIsoDate("2026-02-29")).toBe(false);
    expect(isIsoDate("2028-02-29")).toBe(true);
  });

  it("calcule la couverture annuelle pour la frise", () => {
    const coverage = recurringCoverage(cal().periods);
    expect(coverage).toHaveLength(366);
    expect(coverage[0]).toBe("hiver");
    expect(coverage[200]).toBe("ete");
    expect(coverage.every((s) => s !== null)).toBe(true);
  });

  it("normalise un fichier incomplet", () => {
    expect(normalizeCalendar({ periods: [{ season: "ete", from: "06-01", to: "08-31" }, "n'importe quoi"] }, { timezone: "Europe/Paris", default: "hiver" })).toEqual({
      timezone: "Europe/Paris",
      mode: "auto",
      default: "hiver",
      periods: [{ season: "ete", from: "06-01", to: "08-31" }],
    });
  });
});
