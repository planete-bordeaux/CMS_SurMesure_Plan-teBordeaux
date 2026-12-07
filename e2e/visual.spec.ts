import { expect, test } from "@playwright/test";
import { login, OWNER } from "./helpers";

// Une seule connexion pour tout le parcours : les liens de connexion sont limités en débit.
test("éditeur visuel : cliquer, modifier en direct, écrire dans la page, copier-coller, enregistrer, onglet SEO", async ({ page }) => {
  await login(page, OWNER, { editorMode: "visual" });
  await page.goto("/sites/hotel-demo/contenu/pages/fr/accueil");

  // La vraie page du site s'affiche, avec ses zones modifiables repérées.
  await expect(page.getByText(/\d+ zones modifiables/)).toBeVisible({ timeout: 30_000 });
  const frame = page.frameLocator("iframe[title^='Aperçu de la page']");
  const heading = frame.locator("h1").first();
  await expect(heading).toBeVisible();

  // Clic dans la page → la zone de texte correspondante s'ouvre à droite.
  await heading.click();
  const panel = page.getByRole("complementary", { name: "Modifier" });
  // Champ texte seulement : sur un contenu saisonnier, la case « Titre » des éléments à retirer porte le même libellé.
  const field = panel.getByRole("textbox", { name: /^Titre/ });
  await expect(field).toBeVisible();
  // Le style de l'élément cliqué (hors des champs affichés) est proposé dans le panneau.
  await expect(panel.locator("[data-selection-style]").getByRole("slider", { name: "Taille du titre" })).toBeVisible();

  // La page se met à jour pendant la frappe.
  await field.fill("Un matin au bord du lac");
  await expect(heading).toHaveText("Un matin au bord du lac");
  await expect(page.getByText("1 modification")).toBeVisible();

  // Zone suivante, puis enregistrement (⌘S) : un commit comme en mode formulaire.
  await panel.getByRole("button", { name: "Zone suivante" }).click();
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByText("Enregistré", { exact: true }).first()).toBeVisible();

  // Double-clic sur le titre : il s'écrit directement dans la page, le champ du panneau suit.
  await heading.dblclick();
  await expect(heading).toHaveAttribute("contenteditable", /plaintext-only|true/);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Écrit dans la page");
  await page.keyboard.press("Enter");
  await expect(heading).not.toHaveAttribute("contenteditable");
  await expect(heading).toHaveText("Écrit dans la page");
  await expect(panel.getByRole("textbox", { name: /^Titre/ })).toHaveValue("Écrit dans la page");
  await expect(page.getByText("1 modification")).toBeVisible();

  // ⌘C sur un bloc de texte, ⌘V sur un autre : un nouvel élément est inséré après.
  await frame.locator("p", { hasText: "Des chambres claires" }).first().click();
  await expect(panel.getByRole("button", { name: "Copier" })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+c");
  await expect(page.getByText("Copié : Bloc chambres")).toBeVisible();
  await frame.locator("p", { hasText: "La Table du Lac" }).first().click();
  await page.keyboard.press("ControlOrMeta+v");
  // Copié sur la même page : l'aperçu montre tout de suite le nouvel élément, rendu comme l'original.
  await expect(page.getByText("Collé : Bloc chambres")).toBeVisible();
  await expect(frame.locator("p", { hasText: "Des chambres claires" })).toHaveCount(2);
  await expect(panel.getByRole("heading", { name: "Bloc chambres" })).toBeVisible();
  // Les index des éléments suivants ont été décalés : leurs repères de position libre suivent.
  const offsets = await frame.locator("[data-triaina-offset]").evaluateAll((els) =>
    els.map((el) => `${el.getAttribute("data-triaina-item")}.decalage=${el.getAttribute("data-triaina-offset")}`),
  );
  expect(offsets.length).toBeGreaterThan(3);
  for (const pair of offsets) expect(pair.split("=")[0]).toBe(pair.split("=")[1]);

  // Barre d'outils d'un élément de liste (photo de la galerie) : dupliquer, annuler, glisser-déposer.
  const gallery = frame.locator(".gallery img");
  await expect(gallery).toHaveCount(2);
  const first = await gallery.nth(0).getAttribute("src");
  const second = await gallery.nth(1).getAttribute("src");
  await gallery.nth(0).scrollIntoViewIfNeeded();
  await gallery.nth(0).hover();
  const tools = frame.locator("#__triaina_preview .tools");
  await tools.getByRole("button", { name: "Dupliquer" }).click();
  await expect(gallery).toHaveCount(3);
  await expect(gallery.nth(1)).toHaveAttribute("src", first!);
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await expect(gallery).toHaveCount(2);

  await gallery.nth(0).hover();
  const handle = await tools.getByRole("button", { name: "Déplacer" }).boundingBox();
  const target = await gallery.nth(1).boundingBox();
  await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + handle!.height / 2);
  await page.mouse.down();
  await page.mouse.move(target!.x + target!.width * 0.85, target!.y + target!.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(gallery.nth(0)).toHaveAttribute("src", second!);
  await expect(gallery.nth(1)).toHaveAttribute("src", first!);
  await expect(page.getByText(/déplacé/).first()).toBeVisible();

  // Même chose depuis le panneau : la photo sélectionnée descend d'un cran.
  await gallery.nth(0).click();
  await panel.getByRole("button", { name: "Descendre" }).click();
  await expect(gallery.nth(0)).toHaveAttribute("src", first!);
  await expect(gallery.nth(1)).toHaveAttribute("src", second!);

  // Touche Suppr : la photo sélectionnée est retirée de la page (annulable).
  await gallery.nth(0).click();
  await page.keyboard.press("Delete");
  await expect(gallery).toHaveCount(1);
  await page.locator("[data-sonner-toast]", { hasText: "supprimé" }).getByRole("button", { name: "Annuler" }).click();
  await expect(gallery).toHaveCount(2);
  await expect(gallery.nth(0)).toHaveAttribute("src", first!);

  // ⌘Z dans la page : la dernière action est annulée (une étape), ⇧⌘Z la refait ; bouton de la barre du bas.
  await gallery.nth(0).click();
  await page.keyboard.press("Delete");
  await expect(gallery).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(gallery).toHaveCount(2);
  await expect(gallery.nth(0)).toHaveAttribute("src", first!);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(gallery).toHaveCount(1);
  await page.locator("[data-history]").getByRole("button", { name: /Annuler la dernière modification/ }).click();
  await expect(gallery).toHaveCount(2);
  await expect(gallery.nth(0)).toHaveAttribute("src", first!);

  // Panneau Structure : les blocs de la page en arbre ; un clic sélectionne le bloc.
  await page.getByRole("button", { name: "Structure de la page" }).click();
  const tree = page.locator("[data-structure-panel] [role=treeitem]");
  await expect(tree.first()).toBeVisible();
  expect(await tree.count()).toBeGreaterThan(3);
  await page.keyboard.press("Escape");

  // Glisser l'élément lui-même (sans viser la poignée) : la photo passe après sa voisine.
  const a = await gallery.nth(0).boundingBox();
  const b = await gallery.nth(1).boundingBox();
  await page.mouse.move(a!.x + a!.width / 2, a!.y + a!.height / 2);
  await page.mouse.down();
  await page.mouse.move(b!.x + b!.width * 0.85, b!.y + b!.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect(gallery.nth(0)).toHaveAttribute("src", second!);
  await expect(gallery.nth(1)).toHaveAttribute("src", first!);

  // Position libre : on lâche un texte dans un espace vide, il reste à cet endroit (décalage écrit dans le contenu).
  const bloc = frame.locator("p", { hasText: "La Table du Lac" }).first().locator("xpath=ancestor::section[1]");
  await bloc.scrollIntoViewIfNeeded();
  const box = await bloc.boundingBox();
  await page.mouse.move(box!.x + 60, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + 120, box!.y + box!.height / 2 - 10, { steps: 6 });
  await page.mouse.move(box!.x + 200, box!.y + box!.height / 2 - 20, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByText(/Élément placé/)).toBeVisible();
  const moved = await bloc.evaluate((el) => getComputedStyle(el).getPropertyValue("--triaina-x"));
  expect(parseFloat(moved)).toBeGreaterThan(60);
  await bloc.click();
  await expect(panel.getByRole("button", { name: "Remettre en place" })).toBeVisible();
  await panel.getByRole("button", { name: "Remettre en place" }).click();
  await expect.poll(() => bloc.evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue("--triaina-x")) || 0)).toBe(0);

  // Style réglable (data-triaina-style) : poignée de taille sur le bloc sélectionné, curseur et pastilles de la charte.
  await bloc.click();
  const slider = panel.getByRole("slider", { name: "Taille du texte" });
  await expect(slider).toBeVisible();
  const resize = frame.locator(".resize");
  await expect(resize).toBeVisible();
  const grip = await resize.boundingBox();
  const before = await bloc.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  await page.mouse.move(grip!.x + grip!.width / 2, grip!.y + grip!.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip!.x + 200, grip!.y + 10, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByText(/Taille réglée à \d+ %/)).toBeVisible();
  const size = Number(await slider.inputValue());
  expect(size).toBeGreaterThan(100);
  await expect.poll(() => bloc.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThan(before);
  // Largeur du bloc : poignée au milieu du bord droit (en px) ; le bloc s'élargit.
  const gx = frame.locator(".gx");
  await expect(gx).toBeVisible();
  const wGrip = await gx.boundingBox();
  const widthBefore = await bloc.evaluate((el) => el.getBoundingClientRect().width);
  await page.mouse.move(wGrip!.x + wGrip!.width / 2, wGrip!.y + wGrip!.height / 2);
  await page.mouse.down();
  await page.mouse.move(wGrip!.x + 90, wGrip!.y + wGrip!.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByText(/Largeur réglée à \d+ px/)).toBeVisible();
  await expect.poll(() => bloc.evaluate((el) => el.getBoundingClientRect().width)).toBeGreaterThan(widthBefore + 60);
  await expect(panel.getByRole("slider", { name: "Largeur du bloc" })).toBeVisible();
  // Hauteur du bloc : poignée au milieu du bord bas.
  const gy = frame.locator(".gy");
  await expect(gy).toBeVisible();
  const hGrip = await gy.boundingBox();
  const heightBefore = await bloc.evaluate((el) => el.getBoundingClientRect().height);
  await page.mouse.move(hGrip!.x + hGrip!.width / 2, hGrip!.y + hGrip!.height / 2);
  await page.mouse.down();
  await page.mouse.move(hGrip!.x + hGrip!.width / 2, hGrip!.y + 120, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByText(/Hauteur réglée à \d+ px/)).toBeVisible();
  await expect.poll(() => bloc.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThan(heightBefore + 80);

  // Sélection multiple : ⇧ + clic sur un autre texte, deux cadres numérotés ; Échap revient à la sélection simple.
  await bloc.click();
  const other = frame.locator("section.texte").filter({ hasNotText: "La Table du Lac" }).first();
  await other.scrollIntoViewIfNeeded();
  await other.click({ modifiers: ["Shift"] });
  await expect(frame.locator(".multi .n")).toHaveText(["1", "2"]);
  await expect(frame.locator(".gx")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(frame.locator(".multi:visible")).toHaveCount(0);
  await bloc.scrollIntoViewIfNeeded();
  await bloc.click();

  await panel.getByRole("radio", { name: "Nuit" }).click();
  await expect(bloc).toHaveAttribute("data-triaina-fond", "nuit");
  await expect.poll(() => bloc.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(11, 20, 40)");

  // Rien de tout ça n'est enregistré : on annule (la page enregistrée est rechargée).
  await page.getByRole("button", { name: "Annuler les modifications" }).click();
  await expect(page.getByText(/\d+ zones modifiables/)).toBeVisible({ timeout: 30_000 });
  await expect(gallery).toHaveCount(2);
  await expect(gallery.nth(0)).toHaveAttribute("src", first!);
  await expect(frame.locator("p", { hasText: "Des chambres claires" })).toHaveCount(1);

  // Un lien de la page propose d'ouvrir la page correspondante dans l'éditeur (la page vient d'être rechargée : on
  // attend qu'elle soit reliée à l'éditeur).
  await expect(async () => {
    await frame.getByRole("link", { name: "Chambres", exact: true }).first().click();
    await expect(page.getByRole("button", { name: "Ouvrir la page" })).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 20_000 });
  await expect(page).toHaveURL(/\/contenu\/pages\/fr\/accueil$/);
  // ⌘/Ctrl + clic sur le lien (comme la pastille « Ouvrir la page ↗ » d'un élément sélectionné) : ouverture directe.
  await frame.getByRole("link", { name: "Chambres", exact: true }).first().click({ modifiers: ["ControlOrMeta"] });
  await expect(page).toHaveURL(/\/contenu\/pages\/fr\/chambres$/, { timeout: 15_000 });
  await expect(page.getByText(/\d+ zones modifiables/)).toBeVisible({ timeout: 30_000 });

  // Le mode formulaire reste disponible.
  await page.getByRole("radio", { name: "Formulaire" }).click();
  await expect(page.getByLabel("Balise title")).toBeVisible();
  await expect(page.getByText("Accroche", { exact: true }).first()).toBeVisible();

  // Onglet SEO : référencement, contrôles et canonical de chaque version, sans les blocs visuels.
  await page.getByRole("radio", { name: "SEO" }).click();
  await expect(page.getByText("Référencement de la page")).toBeVisible();
  await expect(page.getByLabel("Balise title")).toBeVisible();
  await expect(page.locator("[data-seo-checks]")).toContainText("Balise title");
  await expect(page.locator("[data-seo-versions]")).toContainText("Page principale");
  await expect(page.locator("[data-seo-versions]")).toContainText("/hiver/fr/chambres · canonical vers /fr/chambres");
  await expect(page.getByText("Accroche", { exact: true })).toHaveCount(0);
});

test("aperçu : zoom (Ajuster, menu, ⌘+ / ⌘− / ⌘0), mémorisé, défilement horizontal, clic et position libre justes", async ({ page }) => {
  await login(page, OWNER, { editorMode: "visual" });
  await page.goto("/sites/hotel-demo/contenu/pages/fr/accueil");
  await expect(page.getByText(/\d+ zones modifiables/)).toBeVisible({ timeout: 30_000 });
  const iframe = page.locator("iframe[title^='Aperçu de la page']");
  const frame = page.frameLocator("iframe[title^='Aperçu de la page']");
  const scroller = page.locator("[data-preview-scroller]");
  const trigger = page.locator("[data-preview-zoom]").getByRole("button", { name: /^Zoom de l'aperçu/ });
  const percent = async () => Number((await trigger.textContent())!.replace(/\D/g, ""));
  const overflows = () => scroller.evaluate((el) => el.scrollWidth > el.clientWidth + 1);

  // « Ajuster » par défaut : la page de 1280 px tient dans la place (réduite), sans défilement horizontal.
  await expect(trigger).toHaveAccessibleName(/ajusté à la fenêtre/);
  const fit = await percent();
  expect(fit).toBeLessThan(100);
  await expect(iframe).toHaveCSS("width", "1280px");
  expect(await overflows()).toBe(false);

  // ⌘+ (focus dans l'éditeur) : niveau suivant.
  await page.keyboard.press("ControlOrMeta+Equal");
  await expect.poll(percent).toBeGreaterThan(fit);
  await expect(trigger).not.toHaveAccessibleName(/ajusté/);

  // Menu : 125 % ; le cadre garde 1280 px, seule l'échelle change, et la zone défile horizontalement.
  await trigger.click();
  await page.getByRole("menuitemradio", { name: "125 %" }).click();
  await expect(trigger).toHaveText("125 %");
  await expect(iframe).toHaveCSS("width", "1280px");
  expect(await overflows()).toBe(true);

  // Clic dans la page agrandie : le bon champ s'ouvre.
  const heading = frame.locator("h1").first();
  await heading.click();
  const panel = page.getByRole("complementary", { name: "Modifier" });
  await expect(panel.getByRole("textbox", { name: /^Titre/ })).toBeVisible();

  // Focus dans la page de l'aperçu : ⌘− / ⌘+ y règlent aussi le zoom (pas celui du navigateur).
  await page.keyboard.press("ControlOrMeta+Minus");
  await expect(trigger).toHaveText("100 %");
  await page.keyboard.press("ControlOrMeta+Equal");
  await expect(trigger).toHaveText("125 %");

  // Position libre à 125 % : l'élément suit le pointeur, le décalage enregistré est en pixels de la page (100 / 1,25).
  const bloc = frame.locator("p", { hasText: "La Table du Lac" }).first().locator("xpath=ancestor::section[1]");
  await bloc.scrollIntoViewIfNeeded();
  const box = (await bloc.boundingBox())!;
  const view = (await scroller.boundingBox())!;
  const x = Math.max(box.x, view.x) + 60;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 50, y - 10, { steps: 6 });
  await page.mouse.move(x + 100, y - 20, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByText(/Élément placé/)).toBeVisible();
  const moved = parseFloat(await bloc.evaluate((el) => getComputedStyle(el).getPropertyValue("--triaina-x")));
  expect(moved).toBeGreaterThan(70);
  expect(moved).toBeLessThan(90);
  await page.getByRole("button", { name: "Annuler les modifications" }).click();
  await expect(page.getByText(/\d+ zones modifiables/)).toBeVisible({ timeout: 30_000 });

  // Choix mémorisé pour l'appareil (rechargement), propre à chaque appareil.
  await page.reload();
  await expect(page.getByText(/\d+ zones modifiables/)).toBeVisible({ timeout: 30_000 });
  await expect(trigger).toHaveText("125 %");
  await page.getByRole("radio", { name: "Mobile" }).click();
  await expect(trigger).toHaveAccessibleName(/ajusté à la fenêtre/);
  await expect(iframe).toHaveCSS("width", "390px");
  await page.getByRole("radio", { name: "Ordinateur" }).click();
  await expect(trigger).toHaveText("125 %");

  // ⌘0 : retour à « Ajuster ».
  await page.keyboard.press("ControlOrMeta+0");
  await expect(trigger).toHaveAccessibleName(/ajusté à la fenêtre/);
  expect(await overflows()).toBe(false);
});
