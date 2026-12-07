import { describe, expect, it } from "vitest";
import { foldText, groupEntries } from "./groups";

const e = (name: string, group?: string) => ({ name, group });

describe("groupEntries", () => {
  it("laisse à plat les contenus sans groupe, dans l'ordre", () => {
    const out = groupEntries([e("a"), e("b")]);
    expect(out.loose.map((x) => x.name)).toEqual(["a", "b"]);
    expect(out.groups).toEqual([]);
  });

  it("regroupe sur un ou deux niveaux, dans l'ordre de première apparition", () => {
    const out = groupEntries([e("a"), e("g1", "Guide"), e("p1", "Français / Pages"), e("g2", "Guide"), e("p2", "Français / Pages"), e("f1", "Français / Guide")]);
    expect(out.loose.map((x) => x.name)).toEqual(["a"]);
    expect(out.groups.map((g) => [g.title, g.count])).toEqual([["Guide", 2], ["Français", 3]]);
    expect(out.groups[1]!.children.map((c) => [c.title, c.entries.map((x) => x.name)])).toEqual([["Pages", ["p1", "p2"]], ["Guide", ["f1"]]]);
  });

  it("ignore les espaces autour du séparateur", () => {
    expect(groupEntries([e("x", "Français/Pages")]).groups[0]!.children[0]!.title).toBe("Pages");
  });
});

describe("foldText", () => {
  it("ignore casse et accents", () => {
    expect(foldText("Hébergements")).toBe("hebergements");
  });
});
