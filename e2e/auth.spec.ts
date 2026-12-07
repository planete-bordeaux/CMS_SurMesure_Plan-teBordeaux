import { expect, test } from "@playwright/test";
import { login, OWNER } from "./helpers";

test.describe("connexion par lien magique", () => {
  test("redirige vers la connexion sans session", async ({ page }) => {
    await page.goto("/sites/hotel-demo");
    await expect(page).toHaveURL(/\/connexion\?suite=%2Fsites%2Fhotel-demo/);
    await expect(page.getByRole("heading", { name: "Bon retour" })).toBeVisible();
  });

  test("une adresse inconnue affiche le même écran, sans e-mail envoyé", async ({ page }) => {
    await page.goto("/connexion");
    await page.getByLabel("Adresse e-mail").fill("inconnu@exemple.fr");
    await page.getByRole("button", { name: "Recevoir un lien de connexion" }).click();
    await expect(page.getByRole("heading", { name: "Vérifiez votre boîte mail" })).toBeVisible();
    const response = await page.request.get("/api/dev/mailbox?to=inconnu@exemple.fr");
    expect(await response.json()).toEqual([]);
  });

  test("le lien connecte, puis la déconnexion ramène à l'écran de connexion", async ({ page }) => {
    await login(page, OWNER);
    await expect(page.getByRole("heading", { name: /Bonjour|Bonsoir/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Hôtel Démo/ })).toBeVisible();
    await page.getByRole("button", { name: /LU/ }).first().click();
    await page.getByRole("menuitem", { name: "Se déconnecter" }).click();
    await expect(page).toHaveURL(/connexion/);
  });

  test("un lien déjà utilisé est refusé", async ({ page }) => {
    await login(page, OWNER);
    const messages = await (await page.request.get(`/api/dev/mailbox?to=${OWNER}`)).json();
    await page.context().clearCookies();
    await page.goto(messages[0].link);
    await expect(page.getByText("Ce lien a expiré ou a déjà été utilisé")).toBeVisible();
  });
});

test("accès démo de la version locale : un clic ouvre le CMS", async ({ page }) => {
  await page.goto("/connexion");
  const demo = page.getByRole("region", { name: /Accès démo/ });
  await expect(demo).toBeVisible();
  await demo.getByRole("button", { name: /Claire Martin/ }).click();
  await expect(page).toHaveURL(/\/sites\/hotel-demo/);
  await expect(page.getByRole("heading", { name: "Hôtel Démo", level: 1 })).toBeVisible();
});
