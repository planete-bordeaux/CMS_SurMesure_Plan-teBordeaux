import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { login, OWNER } from "./helpers";

/** Audit d'accessibilité automatique (WCAG 2.1 AA) sur les écrans principaux, en clair et en sombre. */
const PAGES = [
  "/",
  "/sites/hotel-demo",
  "/sites/hotel-demo/contenu/pages",
  "/sites/hotel-demo/contenu/pages/fr/accueil",
  "/sites/hotel-demo/medias",
  "/sites/hotel-demo/historique",
  "/sites/hotel-demo/membres",
];

for (const scheme of ["light", "dark"] as const) {
  test(`accessibilité AA (${scheme === "light" ? "clair" : "sombre"})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/connexion");
    const loginResults = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(loginResults.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);

    await login(page, OWNER);
    for (const path of PAGES) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      const serious = results.violations
        .filter((v) => v.impact === "serious" || v.impact === "critical")
        .map((v) => ({ path, id: v.id, nodes: v.nodes.slice(0, 3).map((n) => n.target.join(" ")) }));
      expect(serious, path).toEqual([]);
    }
  });
}
