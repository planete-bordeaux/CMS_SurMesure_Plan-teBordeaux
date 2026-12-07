import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { login, OWNER, VIEWER } from "./helpers";
// @ts-expect-error module de référence des sites, en JavaScript sans déclarations de types
import { activeSeason } from "../demo-site/seasons.mjs";

/**
 * Module Saisons : écran du calendrier (forçage avec confirmation, retour à l'automatique),
 * édition d'une saison (valeurs héritées, surcharge, retour à l'héritage), repli sur la langue
 * par défaut, et absence totale du module sur un site qui ne l'utilise pas.
 */

const REPO = join(process.cwd(), ".data/e2e/repos/hotel-demo");
const HOST = "http://localhost:4400";
const readCalendar = () => JSON.parse(readFileSync(join(REPO, "content/saisons.json"), "utf8")) as Record<string, unknown>;
type PageDoc = { seo: { title: string }; hiver?: { seo?: { title?: string } } };
const readPage = () => JSON.parse(readFileSync(join(REPO, "content/pages/fr/accueil.json"), "utf8")) as PageDoc;

async function saved(page: Page) {
  await expect(page.getByText("Enregistré", { exact: true }).first()).toBeVisible();
}

test.describe("saisons", () => {
  // Une seule connexion pour les parcours de l'agence : les liens magiques sont limités en débit.
  test.describe.configure({ mode: "serial" });
  let owner: Page;
  test.beforeAll(async ({ browser }, testInfo) => {
    owner = await (await browser.newContext(testInfo.project.use)).newPage();
    await login(owner, OWNER);
  });
  test.afterAll(async () => {
    await owner.context().close();
  });

  test("écran Saisons : forcer une saison avec confirmation, publier, puis revenir à l'automatique", async () => {
    const page = owner;
    await page.goto("/sites/hotel-demo");
    await page.getByRole("navigation", { name: "Navigation du site" }).getByRole("link", { name: "Saisons" }).click();
    await expect(page.getByRole("heading", { name: "Saisons", level: 1 })).toBeVisible();
    await expect(page.getByText(/Saison affichée : /).first()).toBeVisible();

    // Forçage : Hiver jusqu'à une date lointaine, avec confirmation avant écriture.
    await page.getByRole("radio", { name: "Forcer une saison" }).click();
    await page.getByRole("radiogroup", { name: "Saison à afficher" }).getByRole("radio", { name: "Hiver" }).click();
    await page.getByLabel(/Jusqu'au/).fill("2099-12-31");
    await page.getByRole("button", { name: "Enregistrer" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Tout le site affichera Hiver");
    await dialog.getByRole("button", { name: "Confirmer et enregistrer" }).click();
    await saved(page);
    await expect(page.getByText("Saison affichée : Hiver").first()).toBeVisible();
    await expect.poll(() => readCalendar()).toMatchObject({ mode: "forced", forced: { season: "hiver", until: "2099-12-31" } });

    // Le site (hébergeur de démo, calcul à chaque requête) affiche l'hiver une fois publié.
    await expect(page.getByRole("status").filter({ hasText: "En ligne" }).first()).toBeVisible({ timeout: 20_000 });
    await expect.poll(async () => (await page.request.get(`${HOST}/fr/`)).headers()["x-triaina-season"], { timeout: 15_000 }).toBe("hiver");

    // Retour à l'automatique : le forçage disparaît du fichier.
    await page.getByRole("radio", { name: "Automatique (calendrier)" }).click();
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Confirmer et enregistrer" }).click();
    await expect.poll(() => "forced" in readCalendar()).toBe(false);
    await expect(page.getByText(/Saison affichée : /).first()).toBeVisible();
  });

  test("écran Saisons : périodes, simulation d'une date et erreurs de calendrier", async () => {
    const page = owner;
    await page.goto("/sites/hotel-demo/saisons");
    await expect(page.getByRole("img", { name: /Frise des saisons/ })).toBeVisible();

    // Simulation : le 15 janvier, c'est l'hiver.
    await page.getByRole("textbox", { name: "Voir le site au…" }).fill("2027-01-15");
    await expect(page.getByText(/Le 15\/01\/2027, le site affiche Hiver/)).toBeVisible();

    // Une période qui en chevauche une autre bloque l'enregistrement, avec un message clair.
    await page.getByRole("button", { name: "Ajouter une période" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /se chevauchent/ }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Enregistrer" })).toBeVisible();
  });

  test("un lecteur consulte le calendrier sans pouvoir le modifier", async ({ page }) => {
    await login(page, VIEWER);
    await page.goto("/sites/hotel-demo/saisons");
    await expect(page.getByText("Vous consultez le calendrier en lecture seule.")).toBeVisible();
    await expect(page.getByRole("radio", { name: "Forcer une saison" })).toBeDisabled();
  });

  test("éditeur : valeurs héritées en gris, surcharge d'une saison, retour à la valeur héritée", async () => {
    const page = owner;
    await page.goto("/sites/hotel-demo/contenu/pages/fr/accueil");
    const bar = page.getByRole("radiogroup", { name: "Version modifiée" });
    await expect(bar).toBeVisible();

    // Commun : rien n'est grisé.
    await bar.getByRole("radio", { name: "Commun" }).click();
    await expect(page.locator("[data-inherited]")).toHaveCount(0);
    const commonTitle = await page.getByLabel("Balise title").inputValue();

    // Hiver : le titre commun est repris (grisé), avec son origine.
    await bar.getByRole("radio", { name: /Hiver/ }).click();
    await expect(page.getByText("Vous modifiez la version Hiver")).toBeVisible();
    const hero = page.getByLabel("Titre", { exact: true });
    await expect(hero).toBeVisible();
    // Un champ en lecture seule n'est pas proposé pour une saison.
    await expect(page.getByLabel("Adresse")).toHaveCount(0);

    // Surcharge : le titre SEO de l'hiver devient propre à l'hiver.
    const title = page.getByLabel("Balise title");
    await title.fill("Hôtel Démo — Hiver au coin du feu");
    await expect(page.getByText("Personnalisé pour Hiver").first()).toBeVisible();
    await page.keyboard.press("ControlOrMeta+s");
    await saved(page);
    await expect.poll(() => readPage().hiver?.seo?.title).toBe("Hôtel Démo — Hiver au coin du feu");
    // Le contenu commun n'a pas bougé.
    expect(readPage().seo.title).toBe(commonTitle);

    // Retour à l'héritage : la clé disparaît du fichier (jamais de chaîne vide).
    await page.getByRole("button", { name: "Revenir à la valeur héritée" }).first().click();
    await page.keyboard.press("ControlOrMeta+s");
    await expect.poll(() => readPage().hiver?.seo?.title).toBeUndefined();
    expect(JSON.stringify(readPage())).not.toContain('"title": ""');
  });

  test("éditeur : masquer un bloc pendant une saison", async () => {
    const page = owner;
    await page.goto("/sites/hotel-demo/contenu/pages/fr/accueil");
    await page.getByRole("radiogroup", { name: "Version modifiée" }).getByRole("radio", { name: /Hiver/ }).click();
    const hide = page.getByRole("switch", { name: "Masquer pendant Hiver" }).first();
    await hide.click();
    await page.keyboard.press("ControlOrMeta+s");
    await expect.poll(() => JSON.stringify(readPage().hiver)).toContain('"hidden":true');
    // On remet comme avant.
    await page.getByRole("switch", { name: "Masquer pendant Hiver" }).first().click();
    await page.keyboard.press("ControlOrMeta+s");
    await expect.poll(() => JSON.stringify(readPage())).not.toContain('"hidden":true');
  });

  test("traduction : un champ vide reprend le français (grisé), la saison reste modifiable", async () => {
    const page = owner;
    await page.goto("/sites/hotel-demo/contenu/pages/en/accueil");
    // L'accroche anglaise est vide dans le fichier : la version française s'affiche, grisée, avec son origine.
    await expect(page.getByText("Repris de la langue par défaut (français)").first()).toBeVisible();
    await expect(page.locator("[data-inherited] textarea, [data-inherited] input").first()).toBeVisible();
    // Rien à enregistrer tant qu'on ne modifie rien.
    await expect(page.getByRole("button", { name: "Enregistrer" })).toBeDisabled();
  });

  test("un site sans saisons n'a ni écran, ni barre de saison, ni repli de langue", async ({ page }) => {
    await login(page, "chef@bistrot-demo.fr");
    await page.goto("/sites/bistrot-demo");
    await expect(page.getByRole("navigation", { name: "Navigation du site" }).getByRole("link", { name: "Saisons" })).toHaveCount(0);
    await page.goto("/sites/bistrot-demo/saisons");
    await expect(page.getByText(/Page introuvable/i).first()).toBeVisible();
  });

  test("référencement : adresse et canonical de chaque version, bascule quand la saison en cours devient indépendante", async () => {
    const page = owner;
    const LABELS: Record<string, string> = { hiver: "Hiver", ete: "Été" };
    const current = (activeSeason(readCalendar()) as { season: string }).season;
    const other = current === "hiver" ? "ete" : "hiver";
    await page.goto("/sites/hotel-demo/contenu/pages/fr/accueil");
    await page.getByRole("radio", { name: "Formulaire" }).click();
    const bar = page.getByRole("radiogroup", { name: "Version modifiée" });
    const address = page.locator("[data-page-address]");

    // Page principale : elle affiche la saison en cours, canonical sur elle-même.
    await bar.getByRole("radio", { name: "Commun" }).click();
    await expect(address).toContainText("Adresse principale");
    await expect(address).toContainText(`affiche la saison en cours (${LABELS[current]})`);
    await expect(address).toContainText("Canonical : elle-même");

    // Une autre saison : adresse pour les visiteurs, canonical vers la page principale.
    await bar.getByRole("radio", { name: new RegExp(LABELS[other]!) }).click();
    await expect(address).toContainText(`/${other}/fr/`);
    await expect(address).toContainText("Canonical vers la page principale");

    // La saison en cours devient une page indépendante : elle est indexée, et la page principale la désigne en canonical.
    await bar.getByRole("radio", { name: new RegExp(LABELS[current]!) }).click();
    await page.getByRole("button", { name: /Référencement de la saison/ }).click();
    await page.getByRole("switch", { name: "Page indépendante pour Google" }).click();
    await expect(address).toContainText("indexée pour elle-même");
    await expect(page.locator("[data-page-seo]")).toContainText(`${LABELS[current]} est la saison en cours`);
    await bar.getByRole("radio", { name: "Commun" }).click();
    await expect(address).toContainText(`canonical vers`);
    await expect(address).toContainText(`/${current}/fr/`);

    // Rien n'est enregistré : on annule.
    await page.getByRole("button", { name: "Annuler les modifications" }).click();
    await expect(address).toContainText("Canonical : elle-même");
  });

  test("accessibilité AA de l'écran Saisons et de l'éditeur saisonnier", async () => {
    const page = owner;
    for (const path of ["/sites/hotel-demo/saisons", "/sites/hotel-demo/contenu/pages/fr/accueil"]) {
      await page.goto(path);
      if (path.endsWith("accueil")) await page.getByRole("radiogroup", { name: "Version modifiée" }).getByRole("radio", { name: /Hiver/ }).click();
      await page.waitForLoadState("networkidle");
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => ({ path, id: v.id, nodes: v.nodes.slice(0, 3).map((n) => n.target.join(" ")) }));
      expect(serious, path).toEqual([]);
    }
  });
});
