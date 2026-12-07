/**
 * Crée le dépôt git de démonstration à partir de /demo-site, avec un petit
 * historique fictif (plusieurs auteurs, dates passées) pour que l'historique
 * du CMS soit parlant dès la première ouverture.
 *
 * Usage : pnpm demo:init            (ne fait rien si le dépôt existe)
 *         pnpm demo:init --reset    (recrée le dépôt)
 */
import { execFileSync } from "node:child_process";
import { cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const SOURCE = join(ROOT, "demo-site");
/** Dossier des dépôts de démonstration (surchargé par les tests de bout en bout). */
export const DEMO_ROOT = process.env.DEMO_ROOT ?? join(ROOT, ".data/repos");
export const DEMO_REPO = join(DEMO_ROOT, "hotel-demo");

const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  );

function git(dir: string, args: string[], env: Record<string, string> = {}) {
  return execFileSync("git", args, { cwd: dir, env: { ...process.env, ...env }, encoding: "utf8" }).trim();
}

const DAY = 24 * 3600 * 1000;
const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();

async function commitAs(dir: string, message: string, author: { name: string; email: string }, msAgo: number, viaCms = true) {
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "-m", message], {
    GIT_AUTHOR_NAME: author.name,
    GIT_AUTHOR_EMAIL: author.email,
    GIT_AUTHOR_DATE: iso(msAgo),
    GIT_COMMITTER_NAME: viaCms ? "Triaina CMS" : author.name,
    GIT_COMMITTER_EMAIL: viaCms ? "cms@triaina.fr" : author.email,
    GIT_COMMITTER_DATE: iso(msAgo),
  });
}

async function edit(dir: string, path: string, transform: (text: string) => string) {
  const file = join(dir, path);
  await writeFile(file, transform(await readFile(file, "utf8")));
}

export async function initDemoRepo(target = DEMO_REPO, { reset = false } = {}) {
  if (await exists(join(target, ".git"))) {
    if (!reset) {
      console.info(`Dépôt de démo déjà présent : ${target} (pnpm demo:init --reset pour le recréer)`);
      return target;
    }
    await rm(target, { recursive: true, force: true });
  }
  await mkdir(target, { recursive: true });
  await cp(SOURCE, target, {
    recursive: true,
    filter: (src) => !/[/\\](dist|node_modules|\.DS_Store)([/\\]|$)/.test(src),
  });

  git(target, ["init", "-q", "-b", "main"]);
  git(target, ["config", "user.name", "Triaina CMS"]);
  git(target, ["config", "user.email", "cms@triaina.fr"]);
  await writeFile(join(target, ".gitignore"), "dist/\n.DS_Store\n");

  const lucas = { name: "Lucas", email: "lucas@triaina.fr" };
  const claire = { name: "Claire Martin", email: "claire@hotel-demo.fr" };
  const hugo = { name: "Hugo Bernard", email: "hugo@hotel-demo.fr" };

  // 1) État initial : quelques valeurs plus anciennes, que l'historique fera évoluer.
  await edit(target, "content/chambres/fr/suite-panoramique.md", (s) => s.replace("prix: 420", "prix: 390"));
  await edit(target, "content/reglages.json", (s) => s.replace('"horaire": "9 h – 20 h"', '"horaire": "10 h – 19 h"'));
  await edit(target, "content/pages/fr/accueil.json", (s) =>
    s.replace("Hôtel Démo — Hôtel 4 étoiles au bord du lac", "Hôtel Démo | Hôtel au bord du lac").replace(
      "un restaurant de saison et un spa ouvert sur les montagnes.",
      "un restaurant et un spa.",
    ),
  );
  await commitAs(target, "Création du site Hôtel Démo", lucas, 14 * DAY, false);

  // 2) Claire met à jour le prix de la suite.
  await edit(target, "content/chambres/fr/suite-panoramique.md", (s) => s.replace("prix: 390", "prix: 420"));
  await commitAs(target, "Mise à jour : Chambres › Suite panoramique (fr)", claire, 6 * DAY);

  // 3) Hugo change les horaires du spa.
  await edit(target, "content/reglages.json", (s) => s.replace('"horaire": "10 h – 19 h"', '"horaire": "9 h – 20 h"'));
  await commitAs(target, "Mise à jour : Coordonnées et réglages", hugo, 2 * DAY);

  // 4) Claire retravaille le SEO de l'accueil.
  await edit(target, "content/pages/fr/accueil.json", (s) =>
    s.replace("Hôtel Démo | Hôtel au bord du lac", "Hôtel Démo — Hôtel 4 étoiles au bord du lac").replace(
      "un restaurant et un spa.",
      "un restaurant de saison et un spa ouvert sur les montagnes.",
    ),
  );
  await commitAs(target, "Mise à jour : Pages › Accueil (fr)", claire, 3 * 3600 * 1000);

  console.info(`✓ Dépôt de démo créé : ${target} (${git(target, ["rev-list", "--count", "HEAD"])} commits)`);
  return target;
}

// Lancé en ligne de commande (et non importé par un test).
/**
 * Second site de démonstration, volontairement minimal : il montre la vue
 * multi-clients et sert aux démonstrations d'isolation (un client ne voit que ses sites).
 */
export const SECOND_DEMO_REPO = join(DEMO_ROOT, "bistrot-demo");

export async function initSecondDemoRepo(target = SECOND_DEMO_REPO, { reset = false } = {}) {
  if (await exists(join(target, ".git"))) {
    if (!reset) return target;
    await rm(target, { recursive: true, force: true });
  }
  await mkdir(join(target, "content"), { recursive: true });
  await writeFile(
    join(target, "triaina.config.yml"),
    `# Bistrot Démo — second site fictif (multi-clients)
site:
  name: Bistrot Démo
  url: https://www.bistrot-demo.fr
content:
  - name: infos
    label: Informations pratiques
    type: file
    path: content/infos.json
    fields:
      - { name: accroche, label: Accroche, type: string }
      - { name: telephone, label: Téléphone, type: string }
      - { name: ouvert_dimanche, label: Ouvert le dimanche, type: boolean }
  - name: carte
    label: La carte
    type: file
    path: content/carte.yml
    fields:
      - name: plats
        label: Plats
        type: list
        summary: "{nom}"
        item:
          type: object
          fields:
            - { name: nom, label: Plat, type: string }
            - { name: prix, label: "Prix (€)", type: number, min: 0 }
`,
  );
  await writeFile(
    join(target, "content/infos.json"),
    JSON.stringify({ accroche: "Cuisine de marché, vins nature.", telephone: "+33 1 23 45 67 89", ouvert_dimanche: false }, null, 2) + "\n",
  );
  await writeFile(
    join(target, "content/carte.yml"),
    "plats:\n  - nom: Œuf parfait, champignons\n    prix: 12\n  - nom: Paleron braisé, purée maison\n    prix: 24\n  - nom: Riz au lait, caramel\n    prix: 9\n",
  );
  git(target, ["init", "-q", "-b", "main"]);
  git(target, ["config", "user.name", "Triaina CMS"]);
  git(target, ["config", "user.email", "cms@triaina.fr"]);
  await commitAs(target, "Création du site Bistrot Démo", { name: "Lucas", email: "lucas@triaina.fr" }, 9 * DAY, false);
  console.info(`✓ Second dépôt de démo créé : ${target}`);
  return target;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const reset = process.argv.includes("--reset");
  initDemoRepo(DEMO_REPO, { reset })
    .then(() => initSecondDemoRepo(SECOND_DEMO_REPO, { reset }))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
