# Rendre un site saisonnier

Module **optionnel** du CMS Triaina : un site change de contenu selon la période (hiver / été, basse / haute
saison…). Sans bloc `seasons` dans `triaina.config.yml`, rien ne change : pas d'écran, pas de barre de saison,
pas de clé supplémentaire dans les fichiers.

Le partage des rôles est simple :

| Le CMS… | Le site… |
|---|---|
| écrit le **calendrier** (`content/saisons.json`) et les **variantes** dans les fichiers de contenu | **calcule la saison à chaque requête** et fusionne commun + variantes |
| montre la saison du jour, les prochaines bascules, l'aperçu de chaque saison | ne dépend d'aucune publication pour changer de saison à minuit |

Le module de référence du site tient dans un fichier sans dépendance : [`demo-site/seasons.mjs`](../demo-site/seasons.mjs)
(à copier tel quel). Le CMS embarque le même calcul (`src/lib/seasons/`) ; un test (`tests/seasons-parity.test.ts`)
vérifie que les deux donnent exactement les mêmes résultats.

## 1. Configuration

```yaml
seasons:
  file: content/saisons.json        # calendrier (défaut : content/saisons.json)
  timezone: Europe/Paris            # fuseau de l'établissement (défaut : Europe/Paris)
  list:                             # au moins 2 saisons
    - { id: hiver, label: Hiver, color: "#7f9db4" }
    - { id: ete,   label: Été,   color: "#d9a441" }
  preview: "{url}?_season={season}" # comment afficher une saison dans l'aperçu (facultatif)
  seo: true                         # le site publie une adresse par saison (/hiver/fr/…) + option « page indépendante »
  independent_path: "/{season}{url}" # adresse d'une version saisonnière (défaut) : /hiver/fr/
  main_page: season                 # adresse principale : saison en cours (défaut) ou « neutral » (contenu commun)

site:
  default_locale: fr
  locale_fallback: true             # un champ traduit vide reprend la langue par défaut

content:
  - name: pages
    seasonal: true                  # ce contenu a des variantes saisonnières
    main_page: neutral              # facultatif : remplace seasons.main_page pour ce contenu
```

- `id` : minuscules, chiffres, `-` ou `_`. C'est aussi le nom de la clé dans les fichiers de contenu.
- `preview` : le CMS ajoute `?_season=<id>` à la page demandée au site. Le site doit alors afficher cette
  saison (et de préférence la servir en `noindex`). Sans `preview`, l'aperçu montre la saison en cours et le
  CMS le signale.

## 2. Le calendrier

`content/saisons.json`, écrit par l'écran **Saisons** (jamais de champ vide) :

```json
{
  "timezone": "Europe/Paris",
  "mode": "auto",
  "default": "hiver",
  "periods": [
    { "season": "hiver", "from": "12-01", "to": "04-15" },
    { "season": "ete",   "from": "04-16", "to": "11-30" }
  ]
}
```

| Clé | Sens |
|---|---|
| `mode` | `"auto"` : le calendrier décide · `"forced"` : la saison de `forced` s'applique |
| `forced` | `{ "season": "hiver", "until": "2027-01-31" }` — `until` (inclus) est facultatif ; après, retour au calendrier |
| `default` | saison des jours qu'aucune période ne couvre |
| `periods[]` | `from`/`to` au format `MM-JJ` (annuelle, peut enjamber le 31/12) ou `AAAA-MM-JJ` (année précise) |

**Priorité** : forçage > période à année précise > période annuelle > saison par défaut.

### Calcul à chaque requête

```js
import { activeSeason } from "./seasons.mjs";
const { season } = activeSeason(JSON.parse(await readFile("content/saisons.json", "utf8"))); // { season, reason }
```

À faire **à chaque requête** (ou avec un cache de quelques minutes), jamais au build : sinon la saison ne
change qu'à la prochaine publication. Un site purement statique peut publier une version par saison et laisser
son hébergeur choisir (voir `scripts/demo-host.ts`), ou reconstruire à chaque bascule (`nextSwitches`).

`nextSwitches(calendar, now, n)` donne les prochaines dates de bascule ; `validateCalendar(calendar, ids)` donne
les erreurs (saison inconnue, chevauchement, dates invalides) et avertissements (jours non couverts).

## 3. Les variantes dans les contenus

Chaque saison est une **clé à la racine du document**, qui reprend la structure du contenu commun :

```json
{
  "hero": { "titre": "Le lac", "accroche": "Au bord de l'eau", "image": "/assets/lac.webp" },
  "ete": {
    "hero": { "titre": "Le lac, du matin au soir", "image": "/assets/ete/ponton.webp" }
  },
  "hiver": {
    "seo": { "title": "Hôtel Démo — Hiver au coin du feu" },
    "independent": true
  }
}
```

Règles (identiques dans le CMS et dans `resolveContent`) :

1. **Vide = hérite.** Absent, `null`, `""`, `[]` ou objet dont tous les champs sont vides. `false` et `0` sont des valeurs.
2. **Les objets fusionnent** champ par champ ; **une liste renseignée remplace** entièrement la liste commune.
3. `hidden: true` sur un objet le retire pendant la saison ; `hiddenFields: ["image"]` retire certains de ses champs.
4. `independent: true` (à la racine de la saison) : la page saisonnière est indexée pour elle-même
   (`seo.title` / `seo.description` de la saison s'appliquent alors).
5. `seasons: ["hiver"]` (à la racine du document) restreint les saisons du document.
6. **Ordre avec les langues** (`locale_fallback`) : saison de la langue → saison de la langue par défaut →
   commun de la langue → commun de la langue par défaut.

```js
import { activeSeason, resolveContent, seasonIdsOf } from "./seasons.mjs";
const seasonIds = seasonIdsOf(calendar);
const { data, independent } = resolveContent(doc, { season, seasonIds, defaultDoc });
// data : contenu fusionné, sans clés de saison ni hidden/hiddenFields.
```

Le CMS n'écrit jamais `""` pour « revenir à l'héritage » : il **supprime la clé** (et les objets devenus vides).

## 4. Ce que voit la personne qui édite

- **Écran Saisons** : saison du jour et prochaines bascules, mode automatique ou saison forcée (avec
  confirmation et date de fin facultative), frise de l'année, périodes, simulation d'une date, historique.
- **Éditeur** : une barre « Version modifiée » (Commun · Hiver · Été…). Dans une saison, les champs vides
  affichent la valeur héritée en gris avec son origine ; modifier un champ le personnalise (badge + « Revenir à
  la valeur héritée »). Une liste héritée se personnalise d'un bloc. On peut masquer un bloc ou certains de ses
  éléments pendant la saison. Les champs `required` ne sont pas exigés dans une saison ; les champs `readonly`
  et `hidden` n'y sont pas proposés.
- **Droits** : mêmes que pour les contenus (l'éditeur écrit, le lecteur consulte). Chaque enregistrement est un
  commit au nom de la personne et une ligne du journal (`seasons.update`).

### Adresses, canonical et indexation (règles validées pour les sites Sibuet)

Avec `seasons.seo: true`, chaque page saisonnière existe à **plusieurs adresses** :

- l'**adresse principale** (`{url}`, ex. `/fr/restaurant/`) : jamais de redirection saisonnière ; elle affiche la
  saison en cours (`main_page: season`, défaut : la page « s'habille » en hiver dès le début de l'hiver) ou le
  contenu commun seul (`main_page: neutral`) ;
- une **adresse par saison** (`independent_path`, ex. `/hiver/fr/restaurant/`) : faite pour les visiteurs, qui
  voient l'expérience de chaque saison (visuels, menu…).

| Adresse | Cas | Canonical | Indexée |
|---|---|---|---|
| `/{saison}{url}` | saison non indépendante (simple habillage : visuels, PDF) | vers `{url}` | non |
| `/{saison}{url}` | saison **indépendante** (contenu éditorial retravaillé) | elle-même | oui (sitemap, hreflang) |
| `{url}` | affiche une saison non indépendante, ou le contenu commun | elle-même | oui |
| `{url}` | affiche la saison en cours, **indépendante** → même contenu que `/{saison}{url}` | vers `/{saison}{url}` | non (le temps de la saison) |

Le dernier cas évite le contenu dupliqué : pendant l'été, si l'été d'une page est retravaillé, l'adresse principale
(habillée en été) désigne la page d'été comme canonique. Pour éviter ces bascules sur les pages autres que l'accueil,
déclarez `main_page: neutral` (au niveau du bloc `seasons` ou d'un contenu) : leur adresse principale reste neutre et
toujours canonique, seule l'accueil change avec la saison.

Le calcul est fourni, identique dans le CMS et dans les sites (test de parité) :

```js
import { activeSeason, resolveContent, seasonalPage, indexablePaths } from "./seasons.mjs";
const active = activeSeason(calendar).season;
// view : null pour l'adresse principale, ou l'id de la saison lue dans l'adresse (/hiver/…)
const page = seasonalPage(doc, { url, view, active, seasonIds, defaultDoc, independentPath, mainPage });
if (!page) return notFound();                               // saison absente de ce document
const { data } = resolveContent(doc, { season: page.season, seasonIds, defaultDoc });
// <link rel="canonical" href={origin + page.canonical}> ; sitemap : indexablePaths(doc, { url, active, … })
```

L'éditeur affiche, pour chaque version, son adresse et sa canonical (« Canonical vers la page principale »,
« indexée pour elle-même », « l'adresse principale affiche ce même contenu, sa canonical pointe donc vers cette version »).

### Versions indépendantes (une vraie page par saison)

Avec `seasons.seo: true`, chaque saison d'une page propose, dans « Référencement de la saison », l'option
**Page indépendante pour Google**. Une fois activée : la version a son propre `title` et sa propre meta
description, son contenu propre (celui de la barre « Version modifiée »), et **sa propre adresse**
(`independent_path`, par défaut `/{season}{url}` → `/hiver/fr/`). L'aperçu et « Voir la page » ouvrent cette adresse.
Côté site : servir cette adresse avec la saison correspondante, avec une balise `canonical` auto-référente ;
les saisons non indépendantes gardent leur adresse (pour les visiteurs) et leur canonical vers la page principale
(voir le tableau ci-dessus, et `seasonalPage`). Le sélecteur de version
(Commun · Hiver · Été…) est toujours visible sous l'en-tête de l'éditeur, en mode visuel comme en mode formulaire.

## 5. Traductions avec repli (`locale_fallback`)

Avec `site.locale_fallback: true` (et `default_locale`), un champ vide d'une traduction affiche en grisé la
valeur de la langue par défaut, avec la mention « Repris de la langue par défaut (français) ». Rien n'est copié
dans le fichier tant qu'on ne modifie pas le champ. Côté site, `resolveContent(..., { defaultDoc })` applique le
même repli.

## 6. Aperçu et repères

Dans l'aperçu visuel, un site peut relier un élément à une variante avec son repère :
`data-triaina="ete.hero.image@src"` (l'identifiant de saison en préfixe est ignoré pour retrouver le champ).

## 7. Sécurité et compatibilité

- Le fichier calendrier est le **seul** fichier hors contenu que le CMS écrit ; il passe par le garde-fou des chemins.
- Un client ne voit jamais le calendrier d'un autre site (tests d'isolation).
- Un site sans bloc `seasons` ni `locale_fallback` se comporte exactement comme avant (test de non-régression).
