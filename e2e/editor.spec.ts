import { expect, test } from "@playwright/test";
import { EDITOR, login, OWNER } from "./helpers";

test.describe("parcours d'édition complet", () => {
  test("modifier une page, publier, voir l'historique, restaurer", async ({ page }) => {
    await login(page, OWNER);
    // Accueil agence : la suppression d'un site du CMS demande de retaper son nom (on annule : rien n'est supprimé).
    await page.getByRole("button", { name: "Actions pour Bistrot Démo" }).click();
    await page.getByRole("menuitem", { name: "Supprimer du CMS…" }).click();

    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Le dépôt Git, le contenu et l'historique du site ne sont pas touchés");
    const confirm = dialog.getByRole("button", { name: "Supprimer du CMS" });
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel("Nom du site à confirmer").fill("Mauvais nom");
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel("Nom du site à confirmer").fill("bistrot démo");
    await expect(confirm).toBeEnabled();

    // On annule : le site reste.
    await dialog.getByRole("button", { name: "Annuler" }).click();
    await expect(page.getByRole("link", { name: /Bistrot Démo/ })).toBeVisible();

    // Accueil agence → site → collection → document
    await page.getByRole("link", { name: /Hôtel Démo/ }).click();
    await expect(page.getByRole("heading", { name: "Hôtel Démo", level: 1 })).toBeVisible();
    await page.getByRole("navigation", { name: "Navigation du site" }).getByRole("link", { name: "Pages" }).click();
    await expect(page.getByRole("heading", { name: "Pages", level: 1, exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Accueil" }).click();
    await expect(page.getByRole("heading", { name: "Accueil", level: 1 })).toBeVisible();

    // Modification avec compteur et aperçu Google en direct
    const title = page.getByLabel("Balise title");
    await title.fill("Hôtel Démo — Escale lumineuse au bord du lac");
    await expect(page.getByText("1 modification")).toBeVisible();
    await expect(page.getByLabel("Aperçu Google")).toContainText("Escale lumineuse");

    // Enregistrer avec ⌘S → commit → publication
    await page.keyboard.press("ControlOrMeta+s");
    await expect(page.getByText("Enregistré", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: /Publication en cours|En ligne/ }).first()).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "En ligne" }).first()).toBeVisible({ timeout: 20_000 });

    // Historique : la modification apparaît avec un diff lisible
    await page.getByRole("navigation", { name: "Navigation du site" }).getByRole("link", { name: "Historique" }).click();
    await page.getByRole("link", { name: /Mise à jour : Pages › Accueil \(fr\)/ }).first().click();
    await expect(page.getByText("SEO › Balise title")).toBeVisible();
    await expect(page.locator("ins", { hasText: "Escale" })).toBeVisible();
    await expect(page.getByText("Version actuelle")).toBeVisible();

    // Revenir à la version précédente (nouveau commit)
    await page.getByRole("button", { name: "Revenir à la version précédente" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Restaurer" }).click();
    await expect(page.getByText("Version restaurée")).toBeVisible();
    await expect(page.getByLabel("Balise title")).toHaveValue("Hôtel Démo — Hôtel 4 étoiles au bord du lac");
  });

  test("valide les champs et bloque l'enregistrement en cas d'erreur", async ({ page }) => {
    await login(page, OWNER);
    await page.goto("/sites/hotel-demo/contenu/reglages");
    await page.getByLabel("E-mail de réservation").fill("pas-un-email");
    await page.keyboard.press("ControlOrMeta+s");
    // Fenêtre « champs à corriger » : libellé du champ et message ; « Aller au champ » y mène.
    const dialog = page.locator("[data-error-list]");
    await expect(dialog.getByRole("heading", { name: "1 champ à corriger" })).toBeVisible();
    await expect(dialog.getByText("Adresse e-mail invalide.")).toBeVisible();
    await dialog.getByRole("button", { name: "Aller au champ" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByLabel("E-mail de réservation")).toBeFocused();
    await expect(page.getByText("Adresse e-mail invalide.")).toBeVisible();
    // La barre d'enregistrement rouvre la liste.
    await page.locator("[data-show-errors]").click();
    await expect(dialog.getByText("Adresse e-mail invalide.")).toBeVisible();
  });

  test("crée puis supprime une chambre", async ({ page }) => {
    await login(page, OWNER);
    await page.goto("/sites/hotel-demo/contenu/chambres");
    await page.getByRole("button", { name: "Nouveau" }).click();
    await page.getByLabel("Nom").fill("Chambre Famille");
    await page.getByRole("button", { name: "Créer" }).click();
    await expect(page).toHaveURL(/\/contenu\/chambres\/fr\/chambre-famille/);
    await expect(page.getByLabel("Nom")).toHaveValue("Chambre Famille");
    await page.getByRole("button", { name: "Plus d'actions" }).first().click();
    await page.getByRole("menuitem", { name: "Supprimer" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Supprimer" }).click();
    await expect(page).toHaveURL(/\/contenu\/chambres$/);
    await expect(page.getByRole("link", { name: "Chambre Famille" })).toHaveCount(0);
  });

  test("palette ⌘K : recherche plein texte et navigation", async ({ page }) => {
    await login(page, OWNER);
    await page.goto("/sites/hotel-demo");
    await page.keyboard.press("ControlOrMeta+k");
    const palette = page.getByRole("dialog");
    await palette.getByRole("combobox").fill("baie vitrée");
    await palette.getByRole("option", { name: /Suite panoramique/ }).first().click();
    await expect(page.getByRole("heading", { name: "Suite panoramique", level: 1 })).toBeVisible();
  });
});

test("conflit : deux personnes modifient le même champ", async ({ browser }) => {
  const a = await browser.newPage();
  const b = await browser.newPage();
  await login(a, OWNER);
  await login(b, "hugo@hotel-demo.fr");
  const url = "/sites/hotel-demo/contenu/reglages";
  await a.goto(url);
  await b.goto(url);

  await a.getByLabel("Téléphone").fill("+33 4 11 11 11 11");
  await a.keyboard.press("ControlOrMeta+s");
  await expect(a.getByText("Enregistré", { exact: true }).first()).toBeVisible();

  await b.getByLabel("Téléphone").fill("+33 4 22 22 22 22");
  await b.keyboard.press("ControlOrMeta+s");
  const dialog = b.getByRole("dialog");
  await expect(dialog.getByText("Ce contenu a été modifié entre-temps")).toBeVisible();
  await dialog.getByRole("button", { name: "Choisir champ par champ" }).click();
  await expect(dialog.getByText("Coordonnées › Téléphone")).toBeVisible();
  await dialog.getByRole("radio", { name: /Ma version/ }).click();
  await dialog.getByRole("button", { name: "Enregistrer ce choix" }).click();
  await expect(b.getByText("Enregistré", { exact: true }).first()).toBeVisible();
  await expect(b.getByLabel("Téléphone")).toHaveValue("+33 4 22 22 22 22");
});

test("texte riche : les liens du texte montrent ce qu'ils visent (PDF, page) et se modifient", async ({ page }) => {
  await login(page, EDITOR);
  await page.goto("/sites/hotel-demo/contenu/commun/fr");
  const rich = page.locator(".rich-text:visible").first();
  const field = rich.locator("xpath=ancestor::div[contains(@class,'overflow-hidden')][1]");
  const links = field.locator("[data-rich-links]");
  // Double-clic sur un mot du champ (sélection exacte, sans dépendre des touches Fin / flèches du système).
  const pickWord = async (word: string) => {
    const at = await rich.evaluate((el, w) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const i = node.textContent!.indexOf(w);
        if (i === -1) continue;
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + w.length);
        const r = range.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }
      return null;
    }, word);
    await page.mouse.dblclick(at!.x, at!.y);
  };
  await rich.click();

  // Contenu réel du site : lien document (class="doc-a" data-ext="pdf" = badge « PDF ») et lien interne (maillage).
  await rich.evaluate((el) => {
    const data = new DataTransfer();
    data.setData("text/html", ' Procédure : <a class="doc-a" data-ext="pdf" href="/pro/wp-content/uploads/DAE.pdf" target="_blank">CLIQUEZ ICI</a>, voir <a href="/pro/services/actualite">actualités</a>. Voir la brochure ');
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(links).toContainText("Liens du texte (2)");
  await expect(links).toContainText("DAE.pdf");
  await expect(links).toContainText("/pro/services/actualite");
  await expect(rich.locator('a.doc-a[data-ext="pdf"]')).toHaveCount(1);

  // Lien interne : on change la page visée.
  await links.locator("[data-link-row]", { hasText: "actualités" }).getByRole("button", { name: /Modifier l’adresse/ }).click();
  await page.getByLabel("Adresse du lien").fill("/pro/agenda");
  await page.getByRole("button", { name: "Appliquer" }).click();
  await expect(rich.locator('a[href="/pro/agenda"]')).toHaveText("actualités");

  // Lien document : remplacé par un PDF de la médiathèque, le badge du site suit le fichier.
  await links.locator("[data-link-row]", { hasText: "DAE.pdf" }).getByRole("button", { name: /Remplacer par un fichier de la médiathèque/ }).click();
  const picker = page.getByRole("dialog", { name: "Choisir un fichier" });
  await picker.getByText("carte-restaurant.pdf").click();
  await picker.getByRole("button", { name: "Choisir" }).click();
  await expect(links).toContainText("carte-restaurant.pdf");
  await expect(links).not.toContainText("DAE.pdf");
  await expect(rich.locator('a.doc-a[data-ext="pdf"][href$="carte-restaurant.pdf"]')).toHaveCount(1);
  await links.locator("[data-link-row]", { hasText: "carte-restaurant.pdf" }).getByRole("button", { name: /Modifier l’adresse/ }).click();
  await page.getByLabel("Adresse du lien").fill("/pro/wp-content/uploads/Tarifs-2026.xlsx");
  await page.getByRole("button", { name: "Appliquer" }).click();
  await expect(rich.locator('a.doc-a[data-ext="xlsx"][href$="Tarifs-2026.xlsx"]')).toHaveCount(1);

  // Nouveau lien depuis la barre d'outils (la fenêtre ne se referme pas toute seule).
  await pickWord("brochure");
  await field.getByRole("button", { name: "Lien", exact: true }).click();
  await page.getByLabel("Adresse du lien").fill("/pro/wp-content/uploads/FAQ-Nouveaux-Cepages.pdf");
  await page.getByRole("button", { name: "Appliquer" }).click();
  await expect(links).toContainText("Liens du texte (3)");
  await expect(links.locator("[data-link-row]", { hasText: "brochure" })).toContainText("FAQ-Nouveaux-Cepages.pdf");

  // Retirer les liens : la liste disparaît, le texte reste.
  const unlink = links.getByRole("button", { name: /Retirer le lien/ });
  while ((await unlink.count()) > 0) await unlink.first().click();
  await expect(field.locator("[data-rich-links]")).toHaveCount(0);
  await expect(rich).toContainText("Procédure : CLIQUEZ ICI, voir actualités. Voir la brochure");
  await expect(rich.locator("a")).toHaveCount(0);
});
