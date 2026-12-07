# CMS Planète Bordeaux × Triaina — mémo pour Claude

Instance Planète Bordeaux (www.planete-bordeaux.fr, dépôt du site `planete-bordeaux/siteweb_plan-te_bordeaux`, branche `main`) du CMS Triaina,
copiée de `TriainaFR/TriainaCMS` le 7 décembre 2026 (historique repris à zéro) et brandée aux couleurs du client.
Le contrat côté site (`triaina.config.yml`, `data-triaina*`, `triaina-preview.js`, `/apercu`) est **identique** à
Triaina CMS : ne le renommez pas. Une correction du moteur faite dans TriainaCMS se reporte ici à la main (et inversement).
Dépôt GitHub de l'instance : `planete-bordeaux/CMS_SurMesure_Plan-teBordeaux` (`origin`, branche `main`). Railway : projet « observant-rejoicing », CMS sur
https://cmssurmesureplan-tebordeaux-production.up.railway.app (compte administrateur : Cécile Frémont), site sur
https://sitewebplan-tebordeaux-production.up.railway.app (= `site.preview_url`).

CMS Git multi-clients de l'agence Triaina. Le contenu vit dans le dépôt Git de chaque site
(JSON, YAML, Markdown + frontmatter) ; le CMS génère ses écrans à partir de `triaina.config.yml`.
Enregistrer = un commit au nom de la personne. La base du CMS ne stocke que comptes, sites, droits et journal.

## Commandes

```bash
pnpm dev            # serveur de dev (http://localhost:3000)
pnpm app            # « mode application » : build de production locale + serveur (même port)
pnpm setup          # migrations + dépôts de démo + comptes de démo
pnpm demo:host      # hébergeur simulé (http://localhost:4321) : statut de publication
pnpm lint && pnpm typecheck && pnpm test   # doivent passer avant chaque commit
pnpm e2e            # parcours Playwright (build de prod isolée, port 3100)
pnpm db:generate    # après modification de src/lib/db/schema.ts
pnpm apercu:mesure <dépôt> [contenu]   # part des champs retrouvés par l'aperçu visuel
```

Mise en ligne : Railway (`Dockerfile` + `railway.json` + `scripts/start.mjs`, SQLite sur un volume `/data`,
voir README). `PREPROD_PASSWORD` = pré-production : tout le CMS derrière ce mot de passe (middleware), accès démo,
démos embarquées. `/api/sante` : diagnostic des réglages.

Le chemin du projet contient une espace (`Site Web /`) : toujours mettre les chemins entre guillemets.
Utilisez `set -o pipefail` si vous filtrez la sortie d'une commande de vérification.
Installation : `pnpm install --modules-dir=node_modules.nosync` (pnpm 12 refuse d'installer dans le lien
`node_modules` ; le lien reste en place pour Node et les outils).

Le projet est sur le Bureau synchronisé par iCloud, qui duplique les fichiers en cours d'écriture
(`index 2`…). Les dossiers actifs portent donc le suffixe `.nosync` : `node_modules` → `node_modules.nosync`,
`.data` → `.data.nosync` (liens symboliques), `.git` = fichier `gitdir: .git.nosync`, build Next dans
`.next.nosync` (`NEXT_DIST_DIR`, `.next-e2e.nosync` pour Playwright). Ne recréez pas de `.next/` ni de `.git/`.

## Architecture

- `src/lib/config/` : schéma zod de `triaina.config.yml` (`schema.ts`), lecture + rapport d'erreurs en
  français avec lignes et suggestions (`parse.ts`), chemins autorisés (`paths.ts`), migration Pages CMS.
- `src/lib/content/` : lecture/écriture JSON · YAML · Markdown (`document.ts`), valeurs du formulaire et
  calcul des opérations minimales (`values.ts`), validation (`validate.ts`), diff lisible (`diff.ts`),
  fusion à trois versions (`merge3.ts`).
- `src/lib/store/` : interface `ContentStore`, `LocalStore` (plomberie git), `GuardedStore` (garde-fou des
  chemins, obligatoire). `src/lib/github/` : `GitHubStore` (Git Data API, historique par GraphQL),
  clients Octokit, statut de publication, `credentials.ts` (GitHub App : variables d'environnement, sinon
  identifiants chiffrés en base après création en un clic par le flux « manifest »).
- `src/lib/preview/` + `public/triaina-preview.js` + `src/app/apercu/` : **aperçu visuel**. La page du site est
  servie par `/apercu/<jeton>/…` (service `server/services/preview.ts` : jeton signé, droits revérifiés) sur
  une origine dédiée (`lib/preview/origin.ts` : 127.0.0.1 en local, `PREVIEW_ORIGIN` en ligne ; le middleware
  n'y sert que /apercu), sinon en origine opaque (CSP `sandbox`) ; réécrite (`rewrite.ts`), script intégré ;
  `match.ts` relie champs ↔ éléments (valeurs, ordre, interpolation des champs vides, repères `data-triaina`).
  Écran : `features/editor/visual/` (double-clic = écriture dans la page, `clipboard.ts` copier-coller, `structure.ts`
  dupliquer / déplacer / supprimer les éléments repérés `data-triaina-item` ; position libre `data-triaina-offset` = champ
  `{x, y}` appliqué par `--triaina-x/-y`, vue ordinateur, repères d'aimantation ; sélection d'un bloc entier, Échap = parent,
  Suppr = supprimer, panneau `structure-panel.tsx`, dépôt d'image → médiathèque ; style réglable `data-triaina-style` =
  champ-objet dont chaque sous-champ devient `--triaina-<nom>` + `data-triaina-<nom>`, poignées `taille` (coin), `largeur`
  et `hauteur` (bords, taille du cadre), `visual/style.ts` ; sélection multiple ⌘/Ctrl ou ⇧ + clic → `multi`, transmise à
  la fenêtre Claude en `selections` ;
  zoom de l'aperçu `visual/zoom.ts` : « Ajuster » ou 50–150 %, ⌘+ / ⌘− / ⌘0 dans `[data-visual-editor]` ou relayés par la page,
  mémorisé par appareil, cadre toujours à la largeur de l'appareil, défilement horizontal au-delà). L'éditeur redemande la description de
  la page (`rescan`) tant que l'aperçu n'est pas relié (course hydratation / chargement). Contrat côté site : `docs/EDITION-VISUELLE.md`.
  Qualité du repérage sur un dépôt : `pnpm apercu:mesure <dépôt> [contenu]`. Nouvelle instance : `docs/DUPLIQUER-LE-CMS.md`.
- `src/lib/seasons/` + `src/features/seasons/` + `src/features/editor/use-layering.ts` : module **Saisons** (optionnel,
  bloc `seasons` de la config). `resolve.ts` (calendrier, saison active) et `variants.ts` (fusion commun + variantes, adresses et canonical : `seasonalPage`)
  sont **dépendance-free** et jumeaux de `demo-site/seasons.mjs` (test de parité) ; `fields.ts` déduit du schéma commun
  une couche « virtuelle » par saison (champs éparses : vide = clé supprimée, jamais `""`), ce qui réutilise tout le
  circuit de lecture/écriture/fusion/historique. L'éditeur affiche des couches fusionnées (`shown`) et route chaque
  modification vers la bonne couche. Guide : `docs/SAISONS.md`. Sans `seasons`/`locale_fallback`, comportement inchangé.
- `src/server/` : `access.ts` (contrôle d'accès, **appelé par chaque page, action et route**), `session.ts`,
  `site-store.ts` (ouvre le dépôt + config), `services/*` (logique métier, reçoit un `actor` explicite,
  testable sans Next), `actions/*` (Server Actions minces : zod → service → `ActionResult`).
- `src/server/services/assistant.ts` + `src/lib/assistant/proposals.ts` + `src/features/assistant/` : **fenêtre Claude**
  (ANTHROPIC_API_KEY) ; Claude reçoit l'élément sélectionné et les pièces jointes (téléversées dans la médiathèque par le
  circuit habituel ; images jointes, PDF seulement décrits : chemin, taille, pages), propose des opérations (modifier / ajouter / supprimer /
  deplacer) vérifiées côté serveur et rejouées dans l'aperçu, la
  personne les applique au formulaire et enregistre ; plafonds de dépense quotidiens (journal `assistant.message`) ;
  modèle choisi par site (`site.assistant_model`, Réglages › Claude, `lib/assistant/models.ts`).
- `src/server/services/client-spaces.ts` + `src/features/agency/client-spaces.tsx` : **espaces clients** (une organisation
  par client, créée par l'agence propriétaire ; le client y est `admin` : connecte ses sites depuis SON GitHub, invite ses
  membres ; jamais `org:manage`, donc ni GitHub App ni autres espaces). Retour d'installation GitHub d'un client : installation
  libre et récente seulement (`completeInstallation`). Dépôts locaux : agence seulement.
- `src/lib/auth/accounts.ts` : **comptes clients** du CMS verrouillé (invitation par lien d'activation à usage unique,
  mot de passe choisi par l'invité, connexion tant qu'il a accès à un site). L'agence reste fixée par `ADMIN_EMAIL`.
- `src/lib/auth/demo.ts` : **accès démo** de la version locale (un clic sur un compte de démonstration,
  point d'entrée Better Auth « serveur seulement », refusé si `APP_URL` n'est pas localhost).
- `src/app/` : `(auth)` connexion, `(app)` application connectée, `api/` (auth, proxy média, statut, recherche).
- `src/features/*` : écrans (éditeur, médias, historique, membres, réglages…). `src/components/ui` : design system.

## Règles

- **Jamais de contenu en base.** Git est la base de données des contenus.
- **Écriture chirurgicale** : on n'écrit que les champs modifiés (`computeOperations`), on garde les clés
  inconnues, l'ordre des clés et le formatage (indentation, retour final, commentaires YAML).
- **Sécurité** : droits vérifiés côté serveur (`requireSiteAccess`) ; tout accès fichier passe par
  `GuardedStore` ; HTML riche nettoyé (`sanitize-html`), SVG nettoyés, vrai type MIME vérifié.
  Refus d'accès = « introuvable » (on ne révèle pas l'existence d'un site).
- **Textes d'interface** dans `src/lib/i18n/fr.ts` (`t()`, `tn()` pour les pluriels).
- **Design** : tokens dans `src/styles/tokens.css` (`light-dark()`), mélanges `color-mix` **en oklab**
  (oklch donne une teinte rouge aux gris). Accent par site via `accentTokens()` (contraste AA garanti).
- Commentaires en français là où ce n'est pas évident ; identifiants en anglais.
- Tests : Vitest (`src/**/*.test.ts`, `tests/`), dont `tests/isolation.test.ts` (un client ne voit jamais
  un autre site). Playwright dans `e2e/`.

## Données de démo

`demo-site/` = sources de l'Hôtel Démo (fr/en). `pnpm demo:init` crée `.data/repos/hotel-demo` et
`.data/repos/bistrot-demo` (dépôts git avec historique fictif). Comptes : `SEED_OWNER_EMAIL`
(propriétaire), `claire@hotel-demo.fr` et `hugo@hotel-demo.fr` (éditeurs), `direction@hotel-demo.fr`
(lecteur), `chef@bistrot-demo.fr` (éditeur du Bistrot). Visuels régénérables : `pnpm tsx scripts/generate-demo-media.ts`.

Site réel de référence : `TriainaFR/hotelvernet` (dépôt privé, Pages CMS, pages JSON fr/en/ar, ~700 médias).
C'est le banc d'essai de compatibilité : à brancher via la GitHub App, de préférence sur une branche de test.

## Marque

Co-marque « Planète Bordeaux × Triaina » (`src/components/app/logo.tsx`) : le « B grappe » du logotype de la charte
Bordeaux · Bordeaux Supérieur (V2, janvier 2026 ; tracés repris tels quels de `sources/logo_svg.html` du dépôt du site,
la charte interdit d'en changer forme ou couleurs) + le trident Triaina (barre centrale #2563EB) qui signe l'outil.
Mot-symbole « planète bordeaux » en Syne Bold, bas de casse (règle de la charte) ; texte en Manrope. Accent par défaut
rouge Bordeaux #BF1818 (`DEFAULT_ACCENT`, `--brand`), neutres chauds (crème #FAF8F5), lie-de-vin #150E10 en sombre,
panneaux sombres #1C0D11. Couleurs prédéfinies des Réglages = palette de la charte (rouge, Supérieur rouge, claret,
clairet, Supérieur blanc, noir). Icônes : `src/app/icon.svg`, `src/app/apple-icon.tsx`.
