import { expect, test } from "@playwright/test";
import { deflateSync } from "node:zlib";
import { login, OWNER } from "./helpers";

/** PNG valide généré à la volée (dégradé 400 × 300). */
function png(width = 400, height = 300) {
  const crc = (buf: Buffer) => {
    let c = ~0;
    for (const byte of buf) {
      c ^= byte;
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return ~c >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const i = y * (width * 3 + 1) + 1 + x * 3;
      raw[i] = (x * 255) / width;
      raw[i + 1] = (y * 255) / height;
      raw[i + 2] = 160;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

test("envoi d'une image : optimisée en WebP, puis utilisée dans une page", async ({ page }) => {
  await login(page, OWNER);
  await page.goto("/sites/hotel-demo/medias");
  // On attend l'hydratation de la page avant de déposer le fichier.
  await page.waitForLoadState("networkidle");
  await page.locator('input[type="file"]').first().setInputFiles({ name: "Terrasse Été.png", mimeType: "image/png", buffer: png() });
  await expect(page.getByText("Média ajouté")).toBeVisible();
  await expect(page.getByRole("button", { name: /terrasse-ete\.webp/ })).toBeVisible();

  // Fiche média : chemin public et absence d'usage
  await page.getByRole("button", { name: /terrasse-ete\.webp/ }).click();
  await expect(page.getByText("/assets/medias/terrasse-ete.webp", { exact: true })).toBeVisible();
  await expect(page.getByText("Ce média n'est utilisé dans aucun contenu.")).toBeVisible();
  await page.keyboard.press("Escape");

  // Sélection depuis un champ image
  await page.goto("/sites/hotel-demo/contenu/chambres/fr/chambre-classique");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: /Remplacer/ }).first().click();
  const picker = page.getByRole("dialog");
  await picker.getByRole("option", { name: /terrasse-ete\.webp/ }).click();
  await picker.getByRole("button", { name: "Choisir", exact: true }).click();
  await expect(page.getByText("/assets/medias/terrasse-ete.webp", { exact: true })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByText("Enregistré", { exact: true }).first()).toBeVisible();
});
