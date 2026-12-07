# CMS Planète Bordeaux × Triaina

Instance dédiée à **Planète Bordeaux** (Syndicat des AOP Bordeaux, Bordeaux Supérieur et Crémant de Bordeaux,
www.planete-bordeaux.fr) du CMS maison de l'agence **Triaina**, à ses couleurs (charte Bordeaux · Bordeaux Supérieur,
V2 janvier 2026). Même moteur, mêmes fonctionnalités et même contrat côté site (`triaina.config.yml`, repères
`data-triaina`) que Triaina CMS (`TriainaFR/TriainaCMS`) : le dépôt du site Planète Bordeaux fonctionne avec l'un
comme avec l'autre. Dépôt GitHub et service Railway de cette instance : à créer (aucun dépôt distant pour l'instant).

Le CMS maison de l'agence **Triaina** pour les sites statiques de ses clients.
Les clients modifient textes, photos et informations pratiques dans une interface simple.
Chaque enregistrement devient un commit dans le dépôt Git du site, et l'hébergeur (Cloudflare Pages,
Vercel…) republie tout seul.

- **Aucune base de contenus** : le contenu vit dans le dépôt (JSON, YAML, Markdown + frontmatter). Git sert de
  base de données et d'historique.
- **Un fichier décrit tout** : `triaina.config.yml`, à la racine du dépôt, déclare ce qui est modifiable.
  Le CMS génère ses écrans à partir de lui.
- **Multi-clients** : une agence, des sites, des membres avec un rôle par site. L'isolation est vérifiée côté
  serveur à chaque requête.

---

## Sommaire

1. [Démarrage rapide](#démarrage-rapide)
2. [Visite guidée de la démo](#visite-guidée-de-la-démo)
3. [Le fichier triaina.config.yml](#le-fichier-triainaconfigyml) (dont [Saisons](#saisons-module-optionnel))
4. [Créer la GitHub App pas à pas](#créer-la-github-app-pas-à-pas)
5. [Brancher le site d'un client](#brancher-le-site-dun-client)
6. [Déploiement](#déploiement)
7. [Sécurité](#sécurité)
8. [Architecture et développement](#architecture-et-développement)

---

## Démarrage rapide

Prérequis : Node 20 ou plus récent, git, pnpm (`corepack enable pnpm`).

```bash
pnpm install
cp .env.example .env.local        # puis renseignez SEED_OWNER_EMAIL avec votre adresse
pnpm setup                        # base de données, dépôts de démo, comptes de démo
pnpm dev                          # http://localhost:3000
```

`pnpm dev` compile chaque écran à la première visite (quelques secondes). Pour **utiliser** le CMS au quotidien
en local, préférez le **mode application** : un build de production, puis une navigation instantanée.

```bash
pnpm app                          # build + http://localhost:3000 (pnpm app --no-build pour relancer)
```

Dans un second terminal, lancez l'**hébergeur simulé**. Il joue le rôle de Cloudflare Pages : il reconstruit
le site de démo à chaque commit et affiche « Publication en cours… » puis « En ligne » dans le CMS.

```bash
pnpm demo:host                    # site de démo sur http://localhost:4321
```

**Connexion** : en local, le plus simple est l'**accès démo** sous le formulaire : un clic sur un compte de
démonstration (agence, éditrice, lecture seule, Bistrot) ouvre une session, sans e-mail. Sinon, saisissez
l'adresse de `SEED_OWNER_EMAIL` : aucun e-mail n'est envoyé en local, le lien s'affiche dans la console du
serveur et sur l'écran « Vérifiez votre boîte mail ».

L'accès démo n'existe que sur un CMS local : il faut `APP_URL` en `http://localhost`, une requête arrivée par
localhost (pas depuis un autre appareil du réseau) et, en build de production, `ENABLE_DEMO_LOGIN=true`
(posé par `pnpm app`). Seuls les comptes de démonstration sont acceptés, et aucune URL ne l'expose.

Pour tout remettre à zéro : `pnpm demo:init --reset`.

### Projet dans un dossier synchronisé (iCloud, Dropbox…)

Le Bureau macOS est souvent synchronisé avec iCloud, qui duplique les fichiers en cours d'écriture
(`index 2`, `page 2.js`…) et casse git comme Next.js. Les dossiers lourds ou très actifs portent donc le suffixe
`.nosync`, qu'iCloud ignore : `node_modules.nosync` et `.data.nosync` (liens `node_modules` et `.data`),
`.git.nosync` (le fichier `.git` pointe dessus) et `.next.nosync` (dossier de build, `NEXT_DIST_DIR`).
Après un clone ailleurs, rien de tout cela n'est nécessaire.

### Installer comme une application

Le CMS est une application web installable : dans Chrome ou Edge, choisissez « Installer Triaina CMS »
(Dock sur Mac) ; sur iPhone, choisissez « Partager › Sur l'écran d'accueil ».

---

## Visite guidée de la démo

| Compte | Rôle | Ce qu'il voit |
|---|---|---|
| `SEED_OWNER_EMAIL` | Propriétaire (agence) | Tous les sites, membres, réglages, configuration |
| `claire@hotel-demo.fr` | Éditrice | Hôtel Démo uniquement (arrive directement dessus) |
| `hugo@hotel-demo.fr` | Éditeur | Hôtel Démo |
| `direction@hotel-demo.fr` | Lecteur | Hôtel Démo, en lecture seule |
| `chef@bistrot-demo.fr` | Éditeur | Bistrot Démo uniquement |

À essayer :

1. **Accueil agence** : grille des sites, dernière modification, statut en ligne, recherche (`/`).
2. **Hôtel Démo › Pages › Accueil** (avec `pnpm demo:host` lancé) : la vraie page du site s'affiche.
   Cliquez sur un titre ou une photo : sa zone de texte s'ouvre à droite et la page change pendant la frappe.
   Passez en mode **Formulaire** pour la balise title : le compteur, l'aperçu Google et l'aperçu de partage
   suivent en direct. Enregistrez avec `⌘S`. Le badge passe à « Publication en cours… » puis « En ligne ».
3. **Chambres** : collection Markdown (création, suppression, sélection, nombres, interrupteur, liste réordonnable).
4. **Médias** : glissez une photo n'importe où sur la page. Elle est convertie en WebP dans le navigateur.
   La fiche indique où le média est utilisé.
5. **Historique** : diff lisible champ par champ, « Restaurer cette version », « Revenir à la version précédente ».
6. **Conflit** : ouvrez le même contenu dans deux navigateurs (deux comptes), modifiez le même champ, enregistrez.
7. **⌘K** : recherche dans tout le contenu (« baie vitrée »), navigation, thème.
8. **Membres** : invitez une adresse. Le lien d'invitation apparaît dans la console.
9. **/design** : le design system en clair et en sombre, avec le sélecteur d'accent (marque blanche).

---

## Le fichier triaina.config.yml

À placer à la racine du dépôt du site. Exemple complet : [`demo-site/triaina.config.yml`](demo-site/triaina.config.yml).

```yaml
site:
  name: Hôtel Démo
  url: https://www.hotel-demo.fr          # domaine public (aperçu Google)
  preview_url: https://hotel-demo.pages.dev
  locales: [fr, en]                       # langues : utilisées par {locale} dans les chemins
media:
  dir: site/assets/medias                 # dossier des médias dans le dépôt
  public_path: /assets/medias             # chemin écrit dans le contenu
  max_size_mb: 10
preview:                                  # aperçu visuel (facultatif, voir plus bas)
  dir: site                               # site généré versionné dans le dépôt… (sinon : preview_url)
content:
  - name: pages
    label: Pages
    type: collection                      # un fichier par élément
    path: content/pages/{locale}          # un dossier par langue
    format: json                          # json · yaml · md
    label_field: page                     # champ affiché comme titre
    create: false
    delete: false
    view: { columns: [page, seo.title], sort: ordre }
    preview: "{url}"                      # adresse de la page : {champ}, {locale}, {slug}
    fields:
      - { name: page, label: Page, type: string, readonly: true }
      - name: seo
        label: SEO
        type: object
        fields:
          - { name: title, label: Balise title, type: seo_title }
          - { name: description, label: Meta description, type: seo_description }
          - { name: og_image, label: Image de partage, type: image }
      - name: textes
        label: Textes
        type: list
        summary: "{zone}"                  # titre des éléments repliés
        item:
          type: object
          fields:
            - { name: zone, label: Emplacement, type: string, readonly: true }
            - { name: texte, label: Texte, type: richtext }
  - name: reglages
    label: Coordonnées et réglages
    type: file                            # fichier unique
    path: content/reglages.json
    fields:
      - { name: telephone, label: Téléphone, type: string }
      - { name: email, label: E-mail, type: email }
```

### Regrouper les contenus (`group`)

Un site avec beaucoup de contenus (une entrée par page, par langue…) devient illisible dans la barre de gauche.
`group` range une entrée sous un titre repliable, sur un ou deux niveaux :

```yaml
content:
  - name: fr-contact
    label: Contact
    group: Français / Pages        # « Français » > « Pages » ; ou simplement « Pages »
    type: file
    path: content/fr/contact.cms.json
```

La barre de gauche affiche des groupes repliables avec leur nombre de contenus, le groupe de la page ouverte
s'ouvre tout seul (l'état est mémorisé par site) et un filtre apparaît au-delà de 12 contenus. Le tableau de bord
regroupe de la même façon (niveau principal, 12 lignes par groupe, « Afficher les autres »). Sans `group`,
rien ne change. Dans un groupe, évitez de répéter le type dans chaque libellé (« Contact », pas « Page · Contact »).

### Mettre en avant un contenu (`promote`)

Un bouton « Mettre en avant » dans l'éditeur ajoute une carte qui résume le document (titre, photo, extrait, lien)
en tête d'une liste d'une autre page (accueil, liste des actualités…), ou l'en retire, en un commit au nom de la
personne. La carte est construite côté serveur à partir de la version enregistrée du document (le bouton attend
donc que les modifications soient enregistrées) ; elle reste ensuite modifiable sur la page de destination.

```yaml
  - name: articles
    type: collection
    path: content/articles/{locale}
    promote:
      - label: l'accueil                         # « Ajouter à l'accueil » / « Retirer de l'accueil »
        file: content/pages/{locale}/accueil.json  # contenu déclaré ({locale} = langue du document)
        list: actualites.cartes                  # liste d'objets de ce fichier
        match: lien                              # champ qui identifie le document (une carte par document)
        position: start                          # start (défaut) ou end
        max: 10                                  # facultatif : les plus anciennes sortent
        locales: [fr]                            # facultatif : langues des documents concernés
        item:                                    # champs de la carte (les autres restent absents)
          lien: ["{url}", "/actualites/{$slug}"] # liste = solutions de repli, la première entièrement remplie
          image: ["{corps.*.image}", "/img/defaut.webp"]
          titre: "{titre}"
          texte: "{corps.*.texte|texte|120}"
          modele: carte                          # champ masqué fixé par la config
```

Repères : un chemin du document (`*` = premier élément d'une liste où la valeur est remplie), `{$slug}`, `{$locale}`,
`{$today}` ; filtres `texte` (HTML → texte brut), un nombre (coupe au mot, avec « … »), `html` (échappe le texte).

### Actualiser le site, changer de branche

Le CMS relit toujours le dernier commit de la branche suivie (ce n'est pas un cache à vider), mais quand le dépôt
a été modifié hors du CMS (développeur, autre branche fusionnée, déploiement), le bouton **Actualiser** (barre de
gauche et tableau de bord) recharge la configuration, l'état de publication et affiche la branche, le commit et le
nombre de contenus lus. Si la configuration contient des erreurs ou est introuvable, il le dit. Le tableau de bord
indique en permanence `branche · commit`. Réglages › Dépôt › « Changer la branche suivie » (agence) permet de suivre une
autre branche, par exemple pour tester avant de fusionner.

### Types de champs

| Famille | Types | Options propres |
|---|---|---|
| Texte | `string`, `text`, `richtext`, `url`, `email` | `rows` (text) · `inline`, `format: html\|markdown` (richtext) |
| Valeurs | `number`, `boolean`, `select`, `date`, `color` | `step`, `unit`, `slider: true` (curseur, avec `min`/`max`) (number) · `options`, avec `color: "#rrggbb"` par option pour des pastilles (select) |
| Médias | `image`, `file` | `accept: [pdf]` |
| Structure | `list`, `object` | `item`, `summary`, `collapsed` (list) · `fields`, `collapsed` (object) |
| SEO | `seo_title`, `seo_description` | compteurs recommandés 50–60 et 120–160 |
| Données | `json` | `rows` · valeur = **texte** contenant un objet ou un tableau JSON (ex. données structurées schema.org), contrôlé à la saisie et à l'enregistrement, bouton « Mettre en forme » ; rangé dans l'onglet SEO s'il est dans l'objet `seo` ou nommé `json_ld` / `schema` / `donnees_structurees` |

**Style réglable** (taille, zoom, police, fond… dans les limites de la charte) : un champ-objet `apparence` désigné
par `data-triaina-style` dans la page ; poignée de taille dans l'aperçu, curseurs et pastilles dans le panneau, Claude
peut s'en servir. Contrat : `docs/EDITION-VISUELLE.md` § « Style réglable ».

Options communes : `label`, `description` (aide), `required`, `readonly`, `hidden`, `default`,
`placeholder`, `min` / `max` (longueur, valeur ou nombre d'éléments), `pattern`.

### Ce que le CMS garantit à l'enregistrement

- **Seuls les champs modifiés sont réécrits** : les clés inconnues du schéma, l'ordre des clés et le formatage
  (indentation, retour à la ligne final, échappements, commentaires YAML) sont conservés. Les diffs Git restent propres.
- Les champs `readonly` et `hidden` ne sont jamais écrits, même si une requête le tente.
- Un texte riche sans paragraphe (`À PROPOS<br><em>…</em>`) le reste : pas de `<p>` ajouté.
- En Markdown, le corps du fichier est le champ `body` (ajouté automatiquement s'il n'est pas déclaré).

### Téléverser un fichier dans un lien (menu PDF, brochure…)

Un champ de type `url`, ou un champ texte nommé `lien` / `link` / `href` / `url` (mais pas `lien_texte`,
`link_label`, `titre_lien`… qui portent le texte affiché du lien), affiche sous la saisie un bouton
**« Téléverser ou choisir un fichier »** : la médiathèque s'ouvre (PDF par défaut), le fichier est envoyé dans
`media.dir` et son adresse publique devient la valeur du lien (ex. le bouton « Voir le menu » ouvre le nouveau PDF).
Options : `upload: true|false` pour forcer ou retirer le bouton, `accept: [pdf, docx]` pour choisir les extensions.
Le PDF doit être autorisé par `media.accept` (c'est le cas par défaut).

### Migrer depuis Pages CMS

Si un dépôt contient un `.pages.yml` mais pas de `triaina.config.yml`, l'assistant « Connecter un site »
propose de le convertir automatiquement (un commit). Les options sans équivalent sont listées. Si le site
généré est versionné (`site/`, `dist/`…), l'aperçu visuel est activé pour les contenus qui ont un champ `url`.

### Aperçu visuel

L'éditeur affiche **la vraie page du site** : on clique sur un texte ou une photo, sa zone de texte s'ouvre à
côté, et la page change pendant la frappe (y compris les « textes à fournir », remplacés en direct). Le mode
**Formulaire** reste disponible. Ordinateur, tablette, mobile ; « Zone précédente / suivante » pour enchaîner.
Un lien de la page (menu, pied de page…) ouvre la page correspondante dans l'éditeur ; sur un texte qui est
aussi un lien, ⌘-clic (Ctrl-clic) suit le lien au lieu de le modifier.

- **Écrire dans la page** : double-clic sur un texte, on tape directement dans l'aperçu (Entrée ou Échap pour
  terminer, ⌘S pour enregistrer) ; le champ du panneau suit. Collage toujours en texte brut. Pas pour le Markdown
  ni les champs en lecture seule.
- **Copier-coller** : ⌘C sur une zone (bouton, élément de liste, bloc), ⌘V sur une autre (aussi sur une autre page
  du site, boutons Copier / Coller du panneau). Un élément de liste se colle comme nouvel élément après la zone
  visée (même forme exigée) ; un bloc ou un texte remplace celui de même forme. Un nouvel élément apparaît dans
  l'aperçu une fois enregistré et publié.
- **Dupliquer, déplacer, supprimer** : au survol d'un élément de liste (bouton, photo, carte, section), une barre
  d'outils ⠿ (glisser-déposer, y compris vers une autre liste de même forme), ⧉ dupliquer (⌘D), ✕ supprimer, avec
  « Annuler ». Le rendu change tout de suite dans l'aperçu ; le site doit poser `data-triaina-item` / `data-triaina-list`.
- **Position libre** (vue ordinateur) : glisser un texte, un bouton, une image et le lâcher dans un espace vide le
  laisse à cet endroit (décalage `{ x, y }` écrit dans le contenu, « Remettre en place » dans le panneau) ; sur mobile
  la page reste en colonne. Le site pose `data-triaina-offset` et applique `--triaina-x` / `--triaina-y`.
- **Onglet SEO** : title, description, image de partage, référencement par saison, contrôles de longueur et
  adresses / canonical de chaque version, à part des blocs visuels.

Contrat complet côté site (repères, listes, styles de boutons) : [**Édition visuelle**](docs/EDITION-VISUELLE.md).
Fonctionnement avec GitHub et création d'une nouvelle instance du CMS : [**Dupliquer le CMS**](docs/DUPLIQUER-LE-CMS.md).

- **D'où vient la page** : `preview.dir` (site généré versionné dans le dépôt, lu à la branche du site — idéal
  pour une branche de test), sinon `preview.url`, l'adresse de prévisualisation du site, puis son adresse publique.
  Les adresses de `triaina.config.yml` (`site.preview_url`, `site.url`) font foi : une adresse corrigée dans le dépôt
  remplace celle enregistrée à la connexion du site (les Réglages ne servent que si la configuration n'en donne pas).
  Si le site ne répond pas à cette adresse, l'aperçu l'indique (adresse et code d'erreur) au lieu d'attendre.
  Les médias viennent toujours du dépôt : une photo tout juste envoyée s'affiche avant la publication.
- **Quelle page** : `preview` sur chaque contenu, par ex. `"{url}"`, `/{locale}/{slug}`, `/{locale}/chambres/`.
- **Aucune modification du site n'est nécessaire** : le CMS retrouve chaque champ dans la page (texte identique,
  image identique, puis position entre deux voisins pour les champs vides). Sur l'Hôtel Vernet (198 pages) :
  100 % des textes, 97,6 % des textes à fournir et 99,4 % des images sont reliés.
- **Avant de brancher un site** : `pnpm apercu:mesure <dossier du dépôt> [contenu]` charge toutes ses pages
  et indique la part des champs reliés, avec les pages à surveiller.
- **Repères explicites (facultatifs)** : un site peut poser `data-triaina="…"` sur un élément pour le relier sans
  ambiguïté : `data-triaina="hero.titre"`, `data-triaina="textes[id=intro.titre].texte"`,
  `data-triaina="images[id=hero].image@src images[id=hero].alt@alt"`.
- **Sécurité** : la page est servie par le CMS sous `/apercu/<jeton>/…`, sur une **origine dédiée** quand c'est
  possible (`PREVIEW_ORIGIN`, ex. `https://apercu.cms.triaina.fr` ; en local `http://127.0.0.1:<port>` pour un CMS
  sur `localhost`). Cette origine ne partage ni cookies ni interface avec le CMS, et n'y sert que `/apercu` (tout le
  reste répond 404). Sans origine dédiée, le document est isolé en origine opaque (en-tête CSP `sandbox`). Dans
  tous les cas : ni formulaire, ni fenêtre, ni requête réseau, ni navigation du CMS. Le jeton est signé, lié à une
  personne et à un site, valable 1 à 2 h (renouvelé tant que l'écran d'édition reste ouvert) ; les droits
  sont revérifiés à chaque requête. Seul le dossier `preview.dir` est lisible,
  jamais un fichier caché ni la configuration.
- **Langues** : quand les adresses sont traduites (`/fr/evenements-groupes` ↔ `/events-groups`), les boutons
  FR · EN · AR suivent les liens `hreflang` déclarés par la page.

### Fenêtre Claude (assistant)

Avec `ANTHROPIC_API_KEY` (variable Railway), chaque page d'un site affiche **Demander à Claude** dans la barre latérale.
Claude voit la liste des contenus du site, et la page ouverte (schéma + valeurs en cours, modifications non enregistrées
comprises). Il répond, et sur une page ouverte il **propose** des modifications : modifier un champ, ajouter ou supprimer
un élément de liste (un bouton, un bloc…). La proposition s'affiche dans la fenêtre avec le détail champ par champ ;
**Appliquer** la reporte dans le formulaire (et l'aperçu), puis la personne vérifie et **enregistre** elle-même.

- **Sécurité** : droits revérifiés à chaque message (un lecteur discute mais ne reçoit pas de proposition), chaque
  opération vérifiée côté serveur (champ existant et modifiable, valeur valide pour son type, longueurs, options),
  listes modifiées élément par élément (les clés inconnues des éléments existants sont conservées), contenu du site
  traité comme une donnée et jamais comme une consigne, clé d'API uniquement côté serveur, requêtes acceptées depuis le
  CMS seulement (origine vérifiée).
- **Dépense** : plafond quotidien estimé par personne (`ASSISTANT_DAILY_BUDGET_USD`, 5 $ par défaut) et pour tout le CMS
  (`ASSISTANT_DAILY_BUDGET_TOTAL_USD`, 25 $) ; chaque réponse est comptée dans le journal (`assistant.message`).
- **Pièces jointes** (trombone, coller ou déposer ; personnes qui peuvent modifier) : images et PDF passent par le
  téléversement habituel de la médiathèque (formats `media.accept`, `max_size_mb`, vrai type vérifié, nom unique ; ajoutés
  au dépôt tout de suite, comme depuis la médiathèque). Claude voit les images ; d'un PDF il ne reçoit que le chemin, la
  taille et le nombre de pages, et peut proposer de remplacer un lien par ce chemin (« remplace la carte par ce fichier ») —
  le lien ne change qu'après Appliquer puis Enregistrer.
- **Dictée** : bouton micro (Chrome, Edge, Safari) ; la reconnaissance vocale est celle du navigateur, le texte arrive dans
  la zone de saisie et n'est envoyé qu'après relecture. Le micro n'est autorisé que pour le CMS (`Permissions-Policy`).
- **Modèle** : choisi site par site par l'agence dans **Réglages du site › Claude** (Sonnet 5.5 ou Opus 5.5) ;
  sans choix, le modèle par défaut du CMS `ASSISTANT_MODEL` (défaut `claude-sonnet-5-5`), `ASSISTANT_EFFORT` (défaut `high`) ; repli automatique
  d'Anthropic si une demande est refusée par ses filtres.
- Code : `src/server/services/assistant.ts` (contexte, appel, vérification), `src/lib/assistant/proposals.ts`
  (opérations), `src/features/assistant/` (fenêtre). Tests : `tests/assistant.test.ts`, `src/lib/assistant/proposals.test.ts`.

### Saisons (module optionnel)

Pour un site dont le contenu change selon la période (hiver / été…), déclarez un bloc `seasons`, marquez les
contenus concernés avec `seasonal: true` et le CMS ajoute : un écran **Saisons** (calendrier automatique, saison
forcée avec confirmation, frise de l'année, simulation d'une date), une barre **Version modifiée** dans l'éditeur
(Commun · Hiver · Été…) avec valeurs héritées en gris, retour à l'héritage, listes à personnaliser, blocs à
masquer, et un aperçu par saison.

```yaml
seasons:
  file: content/saisons.json
  timezone: Europe/Paris
  list:
    - { id: hiver, label: Hiver, color: "#7f9db4" }
    - { id: ete, label: Été, color: "#d9a441" }
  preview: "{url}?_season={season}"
content:
  - { name: pages, seasonal: true, … }
```

Avec `seo: true`, chaque saison a sa propre adresse (`/hiver/fr/…`) : canonical vers la page principale, ou
auto-référente si la saison est marquée « Page indépendante pour Google » ; la page principale passe sa canonical à
la saison en cours quand celle-ci est indépendante (`main_page: neutral` pour garder une page principale neutre).
Le CMS écrit le calendrier et les variantes (clés d'identifiant de saison à la racine des contenus, jamais de
valeur vide) ; **le site calcule la saison à chaque requête** avec le module de référence
[`demo-site/seasons.mjs`](demo-site/seasons.mjs). Guide complet, format des fichiers et règles de fusion :
[**Rendre un site saisonnier**](docs/SAISONS.md). Sans ce bloc, rien ne change.

### Repli sur la langue par défaut (`site.locale_fallback`)

Avec `site.default_locale` et `site.locale_fallback: true`, un champ vide d'une traduction affiche en grisé la
valeur de la langue par défaut (« Repris de la langue par défaut (français) ») ; rien n'est copié dans le fichier
tant qu'on ne modifie pas le champ. Le site applique le même repli avec `resolveContent(…, { defaultDoc })`.

---

## Créer la GitHub App pas à pas

Une seule GitHub App « Triaina CMS » sert pour tous les clients. Elle est installée **uniquement** sur les
dépôts des sites clients. Permissions minimales, rien d'autre :

- **Contents** : *Read and write* (lire et commiter le contenu) ;
- **Metadata** : *Read-only* (obligatoire) ;
- **Checks** : *Read-only* (statut Cloudflare Pages) ;
- **Commit statuses** : *Read-only* (statut Vercel) ;
- **Deployments** : *Read-only* (statut Railway, Render).

### En un clic depuis le CMS (recommandé)

1. Connecté en **propriétaire**, ouvrez **Connecter un site**. Tant qu'aucune application n'existe, le CMS
   propose « Créer l'application GitHub ».
2. Choisissez *Organisation* et saisissez `TriainaFR` (ou *Compte personnel*), puis **Créer sur GitHub**.
3. GitHub affiche l'application préremplie (nom, permissions ci-dessus, webhook désactivé, adresse de retour) :
   cliquez **Create GitHub App**. Vous revenez dans le CMS.
4. Les identifiants (App ID, clé privée) sont enregistrés **chiffrés** dans la base du CMS
   (AES-256-GCM, clé dédiée `SECRET_BOX_KEY`, distincte du secret des sessions). Aucune clé à copier, aucun fichier `.pem` qui traîne.

> En production, `APP_URL` doit être l'adresse publique du CMS : GitHub y renvoie après la création et
> après chaque installation.

### À la main (variante)

GitHub › *Settings* de l'organisation › *Developer settings* › *GitHub Apps* › **New GitHub App** :
*Homepage URL* = `APP_URL` ; *Setup URL* = `APP_URL/api/github/setup` avec **Redirect on update** ;
*Webhook* décoché ; permissions ci-dessus. Générez une clé privée, puis renseignez `GITHUB_APP_ID`,
`GITHUB_APP_SLUG` et `GITHUB_APP_PRIVATE_KEY` (le fichier `.pem` tel quel ; la conversion PKCS#8 est automatique).
Les variables d'environnement sont prioritaires sur l'application enregistrée en base.
**Ne commitez jamais la clé** et supprimez le `.pem` une fois la variable enregistrée.

---

## Brancher le site d'un client

1. CMS › **Connecter un site** › GitHub › **Installer la GitHub App sur un compte** › choisissez le compte et
   **Only select repositories** › uniquement le dépôt du client (ex. `TriainaFR/hotelvernet`).
2. De retour dans le CMS : choisissez le dépôt puis la branche que surveille l'hébergeur.
   Pour un premier essai sans risque, **créez une branche de test** (copie de la branche principale) :
   vos enregistrements n'y touchent pas le site en ligne.
3. **Vérifier le dépôt** : le rapport indique chaque erreur de `triaina.config.yml` avec sa ligne et une suggestion.
   Si le dépôt n'a qu'un `.pages.yml` (Pages CMS), le CMS propose de le **convertir** : un commit ajoute
   `triaina.config.yml` (langues regroupées, libellés en français), sans toucher au reste.
4. Donnez un nom, l'adresse publique et l'adresse de prévisualisation, puis la couleur d'accent (marque blanche).
5. **Membres › Inviter** : le client reçoit un e-mail avec un lien de connexion, sans mot de passe à créer.

### Un client qui connecte lui-même ses sites (espace client)

Accueil › **Espaces clients** › **Nouvel espace client** (agence, rôle propriétaire) : nom du client et e-mail de son
administrateur. Le CMS donne un lien d'activation à lui transmettre. Dans son espace, cette personne :

- connecte elle-même ses sites (**Connecter un site** › GitHub › **Installer la GitHub App** sur SON compte GitHub,
  « Only select repositories ») et règle ses sites ;
- invite ses collègues (éditeurs, lecteurs) ;
- ne voit ni les autres clients ni les sites de l'agence, ne peut pas créer ni changer la GitHub App du CMS, ni
  brancher un dépôt du serveur. L'agence reste propriétaire de l'espace et voit ses sites.

Prérequis, une fois : la GitHub App doit être **publique** pour s'installer sur un autre compte que celui qui l'a créée
(GitHub › Settings › Developer settings › GitHub Apps › l'application › Advanced › **Make public**). Elle ne donne accès
qu'aux dépôts choisis à l'installation, et seul le CMS s'en sert. Garde-fou : le retour d'installation d'un client n'est
accepté que pour une installation qui n'appartient à aucun autre espace et faite dans les 30 dernières minutes
(`completeInstallation`, `tests/isolation.test.ts`).

Côté hébergeur, rien à faire : Cloudflare Pages ou Vercel reconstruisent le site à chaque commit, et le CMS
lit leur statut (checks / statuses GitHub) pour afficher « Publication en cours… », « En ligne » ou « Échec ».

---

## Déploiement

La V0 tourne parfaitement en local. Pour la mettre en ligne :

### Railway (recommandé)

Le dépôt contient un `Dockerfile`, un `railway.json` et `scripts/start.mjs` : Railway construit l'image et lance le
CMS comme un serveur Node classique. La base SQLite reste un fichier, sur un volume.

**Dans tous les cas**

1. Railway › *New project* › *Deploy from GitHub repo* › le dépôt de cette instance (Planète Bordeaux ; à créer).
2. *Volumes* : un volume monté sur `/data` (base, secret de session, dépôts de démonstration).
3. *Settings › Networking* : *Generate Domain* (ou `cms.triaina.fr`).

Réglages automatiques au démarrage : `APP_URL` déduite du domaine Railway, `DATABASE_URL=file:/data/cms.db`.
**Deux secrets à fournir en variables** (jamais générés sur le volume, pour qu'une copie du volume ne donne pas de
quoi lire la base) : `BETTER_AUTH_SECRET` (sessions et signatures) et `SECRET_BOX_KEY` (chiffrement des identifiants
de la GitHub App), deux valeurs **différentes** d'au moins 32 caractères. Générez-les avec un gestionnaire de mots de passe
(48 caractères aléatoires chacun). Un ancien déploiement dont le secret de session est sur le volume
continue de fonctionner (avertissement dans les journaux) : copiez sa valeur dans `BETTER_AUTH_SECRET` quand vous pouvez.
Sans `SECRET_BOX_KEY` (ou avec une valeur invalide), le CMS **démarre quand même** en mode dégradé : les identifiants
GitHub déjà enregistrés restent lisibles, mais aucun nouveau secret n'est enregistré (avertissement dans les journaux).
Un service Railway avec volume s'arrête avant que le nouveau déploiement démarre : un refus de démarrer le mettrait hors ligne.

**Pré-production (tests, sans compte ni e-mail)**

4. Une seule variable : `PREPROD_PASSWORD` (un mot de passe à partager avec l'équipe).
   - Tout le CMS est protégé par ce mot de passe, demandé par le navigateur (identifiant : n'importe lequel).
   - Derrière : connexion d'un clic avec les comptes de démonstration (agence, éditrice, lecture seule…),
     l'Hôtel Démo et le Bistrot Démo avec leur hébergeur simulé, et les liens de connexion ou d'invitation
     affichés à l'écran (pas besoin de Brevo).
   - Pour tester sur un vrai site : **Connecter un site › Créer sur GitHub**, puis installer la GitHub App sur le
     dépôt du client **avec une branche de test**.

**Production**

4. Pas de `PREPROD_PASSWORD`. `SEED_OWNER_EMAIL` (compte propriétaire, créé au premier démarrage),
   `BREVO_API_KEY` et `MAIL_FROM` (domaine d'envoi authentifié chez Brevo : SPF et DKIM) sont indispensables.
5. Aperçu visuel : ajoutez un second domaine au même service (ex. `apercu.cms.triaina.fr`) et mettez cette adresse
   dans `PREVIEW_ORIGIN`. Sans lui, l'aperçu fonctionne quand même dans Safari et Chrome (origine opaque).
6. En production, seuls les sites branchés sur GitHub sont servis et l'accès démo n'existe pas.

### Vercel

1. Base de données : créez une base **Turso** (libsql, compatible SQLite), puis
   `DATABASE_URL=libsql://…` et `DATABASE_AUTH_TOKEN=…`.
2. Appliquez les migrations : `DATABASE_URL=… DATABASE_AUTH_TOKEN=… pnpm db:migrate`.
3. Importez le dépôt sur Vercel et renseignez les variables de `.env.example` : `APP_URL`, `BETTER_AUTH_SECRET`,
   `BREVO_API_KEY`, `MAIL_FROM` (domaine d'envoi authentifié chez Brevo : SPF et DKIM).
4. Créez le premier compte : `NODE_ENV=production DATABASE_URL=… SEED_OWNER_EMAIL=vous@triaina.fr pnpm db:seed`
   (en production, seuls l'agence et son propriétaire sont créés, sans sites de démonstration).
5. Aperçu visuel : ajoutez un second domaine au projet (ex. `apercu.cms.triaina.fr`) et `PREVIEW_ORIGIN` avec
   cette adresse. Sans lui, l'aperçu fonctionne quand même (isolé en origine opaque) dans Safari et Chrome.
6. En ligne, seuls les sites branchés sur GitHub sont servis (pas les dépôts locaux de démonstration) et
   l'accès démo n'existe pas : la connexion passe par les liens envoyés par Brevo.
7. GitHub App : le plus simple est de la **créer depuis le CMS en ligne** (bouton « Créer sur GitHub »), qui
   enregistre ses identifiants dans la base de production. Une application créée pendant les essais en local
   pointe vers `localhost` et ses identifiants restent dans la base locale : supprimez-la sur GitHub (ou
   reprenez-la avec les variables `GITHUB_APP_*` en mettant à jour sa *Homepage URL* et sa *Setup URL*).

### Cloudflare Workers (OpenNext)

Le code est prêt pour ce déploiement : pas de module natif hors `LocalStore` (désactivé en production),
WebCrypto, `fetch`, schéma SQLite compatible D1. Étapes restantes, hors périmètre de la V0 :
- utiliser `@opennextjs/cloudflare` (`wrangler.jsonc` avec `nodejs_compat`) ;
- importer `@libsql/client/web` (Turso en HTTP), ou basculer `src/lib/db/client.ts` sur `drizzle-orm/d1`
  (même schéma et mêmes migrations) ;
- stocker les caches (limitation de débit) dans la base, ce qui est déjà le cas.

### En production

- `LocalStore` est désactivé (`ALLOW_LOCAL_REPOS` n'est pas défini) : seuls les sites GitHub sont servis.
- Les secrets ne quittent jamais le serveur. Les médias des dépôts privés passent par un proxy authentifié.
- `/design` est masquée, sauf si `ENABLE_DESIGN_PAGE=true`.

---

## Verrouiller le CMS (e-mail + mot de passe)

En ligne, le CMS démarre **verrouillé** (`AUTH_MODE=password`, défaut en production) : connexion par e-mail et mot de
passe uniquement, un compte d'agence (`ADMIN_EMAIL`, accès à tous les sites) et des **comptes clients invités site par
site** (voir ci-dessous), aucun lien envoyé par e-mail, aucun accès démo, aucune inscription libre, pas encore de 2FA. Le CMS refuse de démarrer si `ADMIN_EMAIL` ou le mot de passe manquent.

**Le plus simple (dans Railway, sans terminal)** : ajoutez deux variables au service, `ADMIN_EMAIL` (votre adresse) et
`ADMIN_PASSWORD` (votre mot de passe, 14 caractères minimum), supprimez `PREPROD_PASSWORD`, `ENABLE_DEMO_LOGIN`,
`ENABLE_DEV_MAILBOX`, `SEED_DEMO` et `ALLOW_LOCAL_REPOS`, puis redéployez. Une fois connecté, vous pouvez **supprimer
`ADMIN_PASSWORD` de Railway** : le mot de passe reste enregistré (haché) dans la base. Pour le changer, remettez
`ADMIN_PASSWORD` avec la nouvelle valeur et redéployez.

**Variante sans mot de passe en clair dans Railway** (sur votre ordinateur, dans le dossier du projet) :

```bash
pnpm admin:hash        # demande votre e-mail, votre nom et votre mot de passe (masqué, 14 caractères minimum)
```

Il affiche trois lignes à copier dans les **Variables** du service Railway : `ADMIN_EMAIL`, `ADMIN_NAME` et
`ADMIN_PASSWORD_HASH` (une empreinte scrypt : le mot de passe en clair ne quitte jamais votre machine et n'est
stocké nulle part). Retirez ensuite `PREPROD_PASSWORD`, `ENABLE_DEMO_LOGIN`, `ENABLE_DEV_MAILBOX`, `SEED_DEMO` et
`ALLOW_LOCAL_REPOS`, puis redéployez. Pour changer de mot de passe : relancez `pnpm admin:hash`, remplacez
`ADMIN_PASSWORD_HASH` et redéployez (toutes les sessions sont alors fermées). En local : `pnpm admin:password` écrit
directement dans la base locale (lancez ensuite `AUTH_MODE=password pnpm dev`).

Ce que le verrouillage garantit : session courte (12 h, prolongée à l'usage, cookie `HttpOnly`, `Secure`, `SameSite`) ;
5 tentatives par minute et par IP ; 5 échecs en 15 minutes bloquent l'IP concernée ; une attaque répartie sur beaucoup d'IP
est ralentie (file d'attente, délai croissant) sans jamais bloquer le propriétaire, dont l'appareil déjà connecté passe sans délai ; même réponse quelle que
soit la cause de l'échec (adresse inconnue, non autorisée, mauvais mot de passe) ; les sessions des autres comptes sont
fermées à chaque démarrage et leurs jetons de lien supprimés ; `/api/sante` ne renvoie que `ok`. Voir
[docs/SECURITE.md](docs/SECURITE.md) pour la surface d'attaque et la liste de vérifications d'un test d'intrusion.
En développement et avec `pnpm app`, `AUTH_MODE=link` (liens par e-mail, accès démo) reste le mode par défaut.

### Changer les secrets (fuite chez l'hébergeur, départ d'une personne…)

| Variable | Comment la changer | Effet |
|---|---|---|
| `ADMIN_PASSWORD` (ou `ADMIN_PASSWORD_HASH`) | nouvelle valeur, redéployer | toutes les sessions du compte d'agence sont fermées |
| `BETTER_AUTH_SECRET` | `openssl rand -base64 48`, redéployer | tout le monde est déconnecté ; liens d'aperçu en cours invalides |
| `SECRET_BOX_KEY` | mettre l'ancienne valeur dans `SECRET_BOX_KEY_PREVIOUS`, la nouvelle dans `SECRET_BOX_KEY`, redéployer, ouvrir une page qui utilise GitHub (le secret en base est re-chiffré), puis **retirer** `SECRET_BOX_KEY_PREVIOUS` | identifiants GitHub conservés |
| `ANTHROPIC_API_KEY` | révoquer la clé dans la console Anthropic, en créer une nouvelle | aucun |
| GitHub App | GitHub › Settings › Developer settings › l'application › générer une nouvelle clé privée et **supprimer l'ancienne** ; la poser en `GITHUB_APP_PRIVATE_KEY` (+ `GITHUB_APP_ID`, `GITHUB_APP_SLUG`), prioritaire sur la base | accès aux dépôts conservé |

Les comptes clients (mots de passe hachés en base, jamais en variable) ne sont pas concernés par une fuite des variables.

### Donner accès à un client (un ou plusieurs sites)

Site › **Membres** › **Inviter** › adresse e-mail, nom, rôle (**Éditeur** : modifie et enregistre ; **Lecteur** : consulte).
Variante : cochez **Choisir le mot de passe moi-même** : le compte est activé tout de suite avec ce mot de passe (mêmes
règles, refusé si la personne a déjà le sien), à transmettre par un autre canal que l'adresse.
Sinon, le CMS affiche un **lien d'activation** à copier et à transmettre à la personne (aucun e-mail n'est envoyé) : il sert une
seule fois, reste valable 7 jours, et la personne y choisit son mot de passe (mêmes règles que le compte d'agence), puis
arrive connectée. Elle ne voit que les sites où elle est membre ; pour lui ouvrir un autre site, invitez la même adresse
depuis ce site (pas de nouveau lien : le site s'ajoute à sa liste).

- **Invitation expirée, mot de passe oublié** : menu « … » du membre › **Nouveau lien** (les liens précédents cessent
  de fonctionner ; refusé si la personne a aussi des sites dans une autre organisation).
- **Retirer l'accès** : menu « … » › **Retirer l'accès**. Sans plus aucun site, la personne est déconnectée tout de suite
  et ne peut plus se connecter (son compte et son historique restent, pour une nouvelle invitation).
- Les comptes clients ne sont pas concernés par la fermeture des sessions au démarrage ; seule l'agence est fixée par
  `ADMIN_EMAIL` / `AUTH_ALLOWED_EMAILS`. Code : `src/lib/auth/accounts.ts`, tests : `tests/accounts.test.ts`.

---

## Sécurité

- **Contrôle d'accès côté serveur** sur chaque page, Server Action et route (`src/server/access.ts`).
  Un site inaccessible répond « introuvable ». Des tests prouvent qu'un éditeur du site A ne peut ni lire ni
  écrire le site B (`tests/isolation.test.ts`, `e2e/client.spec.ts`).
- **Garde-fou des chemins** (`GuardedStore`) : chaque fichier lu ou écrit doit être déclaré par la configuration ;
  `..`, chemins absolus, `.git/`, `.github/` refusés ; `triaina.config.yml` réservé à l'agence.
- **Validation** : zod sur toutes les entrées ; texte riche nettoyé côté serveur (liste blanche) ; Markdown
  analysé (lexer `marked`) : HTML brut en liste blanche, liens limités à http(s)/mailto/tel/relatifs ; envois
  vérifiés par signature binaire (vrai type MIME), taille maximale, nom assaini, SVG débarrassés de tout script.
- **En-têtes** : CSP avec nonce, HSTS (en HTTPS), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`,
  `Permissions-Policy`. Cookies `httpOnly`, `secure` (HTTPS), `sameSite=lax`.
- **Actions** : protection CSRF native des Server Actions (vérification d'origine) et `trustedOrigins` de Better Auth.
- **Connexion** : lien magique à usage unique (15 min), jeton stocké haché, limitation par IP (5/min) et par
  adresse (5/h). Même réponse que le compte existe ou non.
- **Journal d'audit** : connexions, modifications, envois, restaurations, invitations, changements de rôle
  (écran Membres).

---

## Architecture et développement

```
src/
├─ app/                  routes Next (App Router) : (auth), (app), api/
├─ components/ui/        design system (Radix + tokens)
├─ components/app/       composants applicatifs (champ, barre d'enregistrement, états vides…)
├─ features/             écrans : editor, media, history, members, sites, shell…
├─ lib/config/           schéma, lecture et rapport de triaina.config.yml, migration Pages CMS
├─ lib/content/          JSON/YAML/Markdown, fusion minimale, validation, diff, fusion à 3 versions
├─ lib/store/            ContentStore, LocalStore, GuardedStore
├─ lib/github/           GitHubStore, clients GitHub App, statut de publication
├─ lib/auth/             Better Auth (lien magique), e-mails Brevo
├─ lib/db/               schéma Drizzle (SQLite / D1 / Turso)
└─ server/               contrôle d'accès, services métier, Server Actions
demo-site/               sources du site de démonstration (Hôtel Démo)
scripts/                 migrations, seed, dépôts de démo, hébergeur simulé, visuels de démo
e2e/                     parcours Playwright
tests/                   tests d'intégration (isolation, médias, historique, site de démo)
```

| Commande | Rôle |
|---|---|
| `pnpm dev` | serveur de développement |
| `pnpm lint` · `pnpm typecheck` · `pnpm test` | vérifications (Vitest) |
| `pnpm e2e` | parcours Playwright complets (build de production isolée) |
| `pnpm db:generate` · `pnpm db:migrate` · `pnpm db:seed` | base de données |
| `pnpm demo:init [--reset]` · `pnpm demo:host` | démonstration locale |

Choix techniques : Next.js 15 (App Router, Server Actions), TypeScript strict, Tailwind CSS v4, Radix,
motion, sonner, cmdk, TanStack Table v8, react-hook-form + zod, Tiptap v3, Drizzle (libsql), Better Auth,
Octokit, Vitest, Playwright + axe.

Hors périmètre de la V0 : aperçu visuel en direct, publication programmée, circuit de validation, stockage R2,
double authentification, facturation, fonctions d'IA.
