import { expect, type Page } from "@playwright/test";

/**
 * Connexion par lien magique, en lisant la boîte aux lettres de test.
 * L'éditeur s'ouvre en mode formulaire, sauf demande contraire (voir visual.spec.ts).
 */
export async function login(page: Page, email: string, options: { editorMode?: "form" | "visual" } = {}) {
  const mode = options.editorMode ?? "form";
  await page.addInitScript((value) => localStorage.setItem("triaina-editor-mode", value), mode);
  await page.goto("/connexion");
  await page.getByLabel("Adresse e-mail").fill(email);
  const before = Date.now();
  await page.getByRole("button", { name: "Recevoir un lien de connexion" }).click();
  await expect(page.getByRole("heading", { name: "Vérifiez votre boîte mail" })).toBeVisible();

  let link: string | undefined;
  await expect
    .poll(
      async () => {
        const response = await page.request.get(`/api/dev/mailbox?to=${encodeURIComponent(email)}`);
        const messages = (await response.json()) as Array<{ link?: string; at: string }>;
        link = messages.find((m) => new Date(m.at).getTime() >= before - 1000)?.link;
        return Boolean(link);
      },
      { timeout: 10_000 },
    )
    .toBe(true);
  await page.goto(link!);
  await expect(page).not.toHaveURL(/connexion/);
}

export const OWNER = "agence@triaina.fr";
export const EDITOR = "claire@hotel-demo.fr";
export const VIEWER = "direction@hotel-demo.fr";
