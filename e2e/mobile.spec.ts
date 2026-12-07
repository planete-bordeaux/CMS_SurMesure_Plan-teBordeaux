import { expect, test } from "@playwright/test";
import { EDITOR, login } from "./helpers";

test("sur téléphone : menu en tiroir, édition et barre d'enregistrement", async ({ page }) => {
  await login(page, EDITOR);
  await page.getByRole("button", { name: "Ouvrir le menu" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Coordonnées et réglages" }).click();
  await expect(page.getByRole("heading", { name: "Coordonnées et réglages" })).toBeVisible();
  const phone = page.getByLabel("Téléphone");
  await phone.fill("+33 4 50 12 34 56");
  const save = page.getByRole("button", { name: /^Enregistrer/ });
  await expect(save).toBeInViewport();
  await save.click();
  await expect(page.getByText("Enregistré", { exact: true }).first()).toBeVisible();
});
