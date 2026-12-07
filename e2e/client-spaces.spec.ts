import { expect, test } from "@playwright/test";
import { login, OWNER } from "./helpers";

// L'agence crée un espace client ; son administrateur s'y connecte, n'y voit aucun site de l'agence et peut connecter
// le sien depuis son GitHub (pas de dépôt du serveur, pas de création de GitHub App).
test("espace client : créé par l'agence, le client connecte lui-même ses sites", async ({ browser }) => {
  const email = `admin-${Date.now()}@client-e2e.fr`;
  const agency = await browser.newPage();
  await login(agency, OWNER);
  await agency.goto("/");
  const section = agency.locator("[data-client-spaces]");
  await section.getByRole("button", { name: "Nouvel espace client" }).click();
  const dialog = agency.getByRole("dialog");
  await dialog.getByLabel("Nom de l'espace (client)").fill("Client E2E");
  await dialog.getByLabel("E-mail de l'administrateur").fill(email);
  await dialog.getByRole("button", { name: "Créer l'espace" }).click();
  await expect(agency.getByText("Espace « Client E2E » créé")).toBeVisible();
  await agency.keyboard.press("Escape");
  await expect(section.getByText("Client E2E")).toBeVisible();
  await agency.close();

  const client = await browser.newPage();
  await login(client, email);
  await client.goto("/");
  await expect(client.locator("[data-client-spaces]")).toHaveCount(0);
  await expect(client.getByText("Hôtel Démo")).toHaveCount(0);
  await client.getByRole("link", { name: "Connecter un site" }).first().click();
  await expect(client).toHaveURL(/\/sites\/nouveau/);
  await expect(client.getByRole("radio", { name: /Dépôt local/ })).toHaveCount(0);
  await expect(client.getByRole("radio", { name: /GitHub/ })).toBeVisible();
  await client.close();
});
