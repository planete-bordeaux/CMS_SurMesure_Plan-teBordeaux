import { expect, test } from "@playwright/test";
import { EDITOR, login, VIEWER } from "./helpers";

test.describe("espace client (isolation et droits)", () => {
  test("une éditrice arrive directement sur son site, sans administration", async ({ page }) => {
    await login(page, EDITOR);
    await expect(page).toHaveURL(/\/sites\/hotel-demo$/);
    const nav = page.getByRole("navigation", { name: "Navigation du site" });
    await expect(nav.getByText("Éditeur")).toBeVisible();
    await expect(nav.getByRole("link", { name: "Membres", exact: true })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Réglages", exact: true })).toHaveCount(0);
  });

  test("elle ne peut ouvrir ni un autre site ni l'administration", async ({ page }) => {
    await login(page, EDITOR);
    for (const path of ["/sites/bistrot-demo", "/sites/bistrot-demo/contenu/infos", "/sites/hotel-demo/membres", "/sites/hotel-demo/reglages", "/sites/nouveau"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: "Page introuvable" }), path).toBeVisible();
    }
    const media = await page.request.get("/api/sites/bistrot-demo/recherche");
    expect(media.status()).toBe(404);
  });

  test("un lecteur consulte sans pouvoir enregistrer", async ({ page }) => {
    await login(page, VIEWER);
    await page.goto("/sites/hotel-demo/contenu/reglages");
    await expect(page.getByText("Vous consultez ce contenu en lecture seule.")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Enregistrer/ })).toHaveCount(0);
    // Pas de relecture forcée du dépôt pour un lecteur (barre latérale ni tableau de bord).
    await expect(page.getByRole("button", { name: /Actualiser/ })).toHaveCount(0);
    await page.goto("/sites/hotel-demo");
    await expect(page.getByRole("button", { name: /Actualiser/ })).toHaveCount(0);
  });
});
