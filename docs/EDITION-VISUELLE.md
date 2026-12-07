# Édition visuelle : rendre un site modifiable depuis l'aperçu

L'éditeur du CMS affiche **la vraie page du site** dans un aperçu. On y clique un texte pour le modifier à droite,
on le double-clique pour l'écrire directement dans la page, on copie-colle un bouton, on duplique, déplace (glisser-
déposer) ou supprime une photo, une carte, une section. Ce document décrit **ce que le site doit faire** pour que
tout cela marche, et **comment le CMS s'y prend**.

Exemples complets : [`demo-site/build.mjs`](../demo-site/build.mjs) (Hôtel Démo), le site Beef Lodge
(`TriainaFR/beeflodges`, section « Édition visuelle (CMS) » de son README, aide `trOffset` de `src/html.mjs`) et
l'Hôtel Vernet (`TriainaFR/hotelvernet`, `docs/EDITION-VISUELLE.md` §10 et décision D-037, aide `withOffset` de
`src/_lib/fields.mjs`).

## 1. Ce que voit la personne qui édite

| Geste | Effet | Écrit dans le contenu |
|---|---|---|
| Clic sur un texte, une photo | le champ s'ouvre à droite (la main reste dans la page) ; en haut du panneau, le fil des blocs qui le contiennent (« Section › Carte ») : un clic sélectionne le bloc | à la frappe |
| Clic dans le vide d'un bloc (section, carte…) | le bloc entier est sélectionné (Monter, Descendre, Dupliquer, Supprimer) ; les commandes du site (flèches d'un curseur, accordéon) restent utilisables | — |
| Échap (sans écrire) | sélectionne le bloc qui contient la sélection (on remonte d'un niveau à chaque appui) | — |
| Suppr / ⌫ (sans écrire) | supprime l'élément de liste sélectionné (ou celui qui contient la zone sélectionnée) | oui, avec « Annuler » |
| Clic sur un lien de la page | notification « Lien vers … » avec **Ouvrir la page** (l'éditeur ne change plus de page tout seul) | — |
| Déposer une photo de l'ordinateur sur une image de la page | envoyée dans la médiathèque (optimisée), puis elle remplace l'image | oui (le média est un commit, le champ à l'enregistrement) |
| Bouton « Structure » (barre de l'aperçu) | arbre des blocs de la page (repères `data-triaina-item`) : clic = sélection, glisser une ligne ou ↑ ↓ = déplacer, corbeille = supprimer | oui, avec « Annuler » |
| Double-clic sur un texte | on tape dans la page ; Entrée / Échap termine, ⌘S enregistre | à la frappe |
| ⌘C sur une zone, ⌘V sur une autre | un élément de liste se colle **après** la zone visée (rendu identique tout de suite s'il vient de la même page) ; un bloc ou un texte remplace celui de même forme | oui |
| Survol d'un élément de liste | barre d'outils : ⠿ déplacer, ⧉ dupliquer (⌘D), ✕ supprimer | oui, avec « Annuler » |
| Panneau de droite (élément sélectionné) | Monter, Descendre, Dupliquer, Supprimer | oui, avec « Annuler » |
| Glisser l'élément lui-même (appui + mouvement) | même chose que ⠿ : une étiquette suit le pointeur, une ligne bleue montre où il sera déposé, la page défile près des bords | oui, avec « Annuler » |
| ⠿ glisser-déposer | déplace l'élément dans sa liste, ou vers une autre liste **de même forme** (un bouton d'une section vers une autre) | oui |
| Glisser un élément et le lâcher **dans un espace vide** (vue ordinateur) | **position libre** : l'élément reste exactement là où on l'a lâché (« ✥ Position libre » sur l'étiquette) ; on le redépose autant de fois qu'on veut | oui : décalage `{ x, y }` en px, avec « Annuler » |
| ⌥ (Alt) maintenu pendant le glisser | force la position libre même au-dessus d'une autre place de la liste | oui |
| Repères roses pendant la position libre | l'élément s'aimante (à 6 px) sur l'axe central et les bords de son bloc parent et de sa section | — |
| Panneau de droite : « Remettre en place » | l'élément revient à sa place normale (décalage 0, 0) | oui |
| « Annuler les modifications » | tout revient à la version enregistrée (l'aperçu est rechargé) | — |

Rien n'est publié tant qu'on n'enregistre pas : enregistrer = un commit, l'hébergeur republie le site.

**Fenêtre Claude** : elle sait quelle zone ou quel bloc est sélectionné (« raccourcis ce titre », « supprime ce bloc »).
Ses propositions (modifier, ajouter, supprimer, **déplacer** un élément de liste) sont rejouées dans l'aperçu dès
qu'on clique sur « Appliquer » (même mécanique que la barre d'outils ; un élément ajouté reprend le rendu d'un voisin).
Une demande qui relève du design ou du code du site (couleurs, mise en page, nouveau bloc…) n'est pas « proposée » :
Claude l'explique et rédige un message pour l'agence. Une image collée ou déposée dans la conversation part dans la
médiathèque ; son chemin s'ajoute au message et Claude peut la placer.

Réordonner ou placer librement ? Pendant le glisser, l'étiquette qui suit le pointeur le dit : « ⇅ Réordonner »
(ligne bleue : l'élément changera de place dans sa liste) ou « ✥ Position libre » (pas de ligne : l'élément suit le
pointeur et restera à cet endroit). Lâcher l'élément sur sa propre place, ou en dehors de toute liste, le place librement.
La position libre ne vaut **que sur ordinateur** (à partir de 992 px) : sur tablette et mobile, la page reste en colonne,
lisible, et l'aperçu tablette / mobile du CMS refuse le placement libre (message).

## 2. Contrat côté site (HTML rendu)

Le site rend sa page côté serveur (pas de contenu chargé en JavaScript : l'aperçu bloque les requêtes réseau). Il
ajoute trois repères. Chemins **pointés**, index numériques (`grill.boutons.1`, jamais `grill.boutons[1]`).

### Champs : `data-triaina`

```html
<h2 data-triaina="intro.titre">Bienvenue</h2>
<img src="/assets/medias/salle.webp" alt="…" data-triaina="hero.image@src hero.alt@alt">
<a class="button" href="/carte" data-triaina="grill.boutons.0.texte grill.boutons.0.lien@href">Voir la carte</a>
```

- `chemin` : le texte de l'élément est la valeur du champ (texte simple ou texte riche) ;
- `chemin@attr` : un attribut (`@src` image, `@href` lien, `@alt`, `@aria-label`, `@placeholder`…) ;
  `@src` sur un élément qui n'est pas une image = image de fond (`style="background-image:url(…)"`) ;
- plusieurs repères séparés par une espace ; chemin du **contenu commun** (sans préfixe de saison) ;
- le texte rendu doit être **exactement** la valeur du fichier (pas de transformation en JavaScript, pas de
  découpage en lettres). Le style (majuscules…) passe par le CSS.
- texte riche : en plus des balises de l'éditeur (gras, italique, liens, listes, titres), le CMS garde les
  `<span class="…">` (classes simples, avec leurs attributs `data-*`) et `<small>` d'une valeur existante, à
  l'édition comme à l'enregistrement : la mise en forme propre au site (police d'accent `signature` de Loire Valley
  Lodges…) survit à une modification du texte. Un `<span>` sans classe ni `data-*` est retiré (son texte reste).

Sans repère, le CMS retrouve quand même la plupart des champs (textes identiques, images, position) ; avec, c'est sûr.

### Éléments de liste : `data-triaina-item` et `data-triaina-list`

```html
<div class="cta" data-triaina-list="grill.boutons">
  <a class="button is-light" href="/carte" data-triaina-item="grill.boutons.0"
     data-triaina="grill.boutons.0.texte grill.boutons.0.lien@href">Voir la carte</a>
  <a class="button is-light-outline" href="/carte.pdf" data-triaina-item="grill.boutons.1"
     data-triaina="grill.boutons.1.texte grill.boutons.1.lien@href">Télécharger</a>
</div>
```

- `data-triaina-item="<liste>.<index>"` sur l'**élément racine** de chaque élément : celui qui, cloné tel quel,
  reproduit l'élément (le `<a>` du bouton, l'`<img>` de la photo, l'`<article>` de la carte, la `<section>`) ;
- tous les `data-triaina` à l'intérieur commencent par ce chemin ;
- `data-triaina-list="<liste>"` sur le **parent direct** des éléments (sert aussi de zone de dépôt quand la liste est vide) ;
- l'apparence d'un élément vient de **ses champs** (ex. `style: contour` → `class="button is-outline"`), pas de sa
  position (pas de `:nth-child`) : c'est ce qui permet de coller un bouton « avec sa forme et sa taille ».

### Position libre : `data-triaina-offset`

Pour qu'un élément se place « n'importe où » (le monter un peu, le décaler à droite…), le site lui donne un champ
`{ x, y }` (pixels, relatifs à sa place normale) et l'applique **par deux variables CSS** :

```html
<section class="texte" data-triaina-item="textes.2" data-triaina="textes.2.texte"
         data-triaina-offset="textes.2.decalage" style="--triaina-x:120px;--triaina-y:-40px">…</section>
```

```css
/* Ordinateur seulement : sur mobile la page reste en colonne. Seuls les éléments réellement décalés
   (variables posées) reçoivent `translate` : les autres restent strictement identiques. */
@media (min-width: 992px) {
  [data-triaina-offset][style*="--triaina-"] { translate: var(--triaina-x, 0) var(--triaina-y, 0); }
}
```

- `data-triaina-offset="<chemin du champ { x, y }>"` sur l'élément qui bouge (souvent le même que `data-triaina-item`,
  mais un élément hors liste — titre d'en-tête, image de mise en page — peut aussi en avoir un) ;
- `style="--triaina-x:…px;--triaina-y:…px"` rendu à partir du contenu (rien si 0, 0) ; le CMS met à jour ces deux
  variables pendant l'édition, la règle CSS fait le reste ;
- `translate` (et non `top`/`left` ou `margin`) : l'élément bouge **sans pousser** les autres, et la mise en page de
  base (ordre, colonnes, mobile) ne change pas. Le sélecteur `[style*="--triaina-"]` évite de poser `translate`
  (qui crée un contexte d'empilement) sur les éléments non décalés. Ne réutilisez pas la propriété `translate` sur ces éléments pour une
  animation (utilisez `transform` pour les animations) ;
- un élément décalé reste dans sa section : prévoyez `overflow: clip` sur la section si un décalage ne doit jamais en
  sortir.

Dans `triaina.config.yml`, le champ s'appelle comme on veut (`decalage` par convention), objet de deux `number`
nommés `x` et `y` ; le CMS refuse de placer un élément si le champ n'a pas cette forme :

```yaml
- name: decalage
  label: Position (ordinateur)
  description: Glissez l'élément dans l'aperçu pour le placer ; 0, 0 = place normale.
  type: object
  collapsed: true
  fields:
    - { name: x, label: Horizontal (px), type: number }
    - { name: y, label: Vertical (px), type: number }
```

Mettez ce champ dans **le schéma partagé** (bloc, bouton, image) : il voyage avec l'élément quand on le duplique, le
copie-colle ou le déplace vers une autre liste.

Éléments imbriqués (un bouton dans un bloc « boutons ») : chacun peut avoir son décalage. **Le plus profond gagne** :
saisir le bouton place ce bouton seul, saisir le bloc à côté des boutons place tout le groupe ; les deux décalages
s'additionnent. « Remettre en place » concerne l'élément cliqué. Le champ peut aussi s'appeler autrement
(`decalage_logo`, `decalage_titre`…) pour un élément hors liste : seule sa forme `{ x, y }` compte. La config accepte
8 niveaux d'imbrication (ex. `colonnes › colonne_1 › bloc › boutons › bouton › decalage › x`).

### Style réglable : `data-triaina-style`

Pour que la personne règle elle-même l'apparence d'un élément (taille d'un texte ou d'une photo, zoom d'une photo dans
son cadre, police, fond, couleur…) **dans les limites de la charte du site**, le site lui donne un champ-objet de
réglages et le désigne par `data-triaina-style`. Le CMS affiche les réglages dans le panneau (curseurs, pastilles de
couleur), les applique en direct dans l'aperçu, et Claude peut s'en servir (« agrandis cette photo »).

```html
<section class="texte" data-triaina-item="textes.2" data-triaina-style="textes.2.apparence"
         data-triaina-taille="120" data-triaina-fond="nuit" style="--triaina-taille:120;--triaina-fond:nuit">…</section>
```

- **Chaque sous-champ** du champ-objet devient, sur l'élément, une variable CSS `--triaina-<nom>` **et** un attribut
  `data-triaina-<nom>`, de même valeur brute (un nombre sans unité, ou la valeur de l'option). Vide = ni variable ni
  attribut : l'élément garde son style d'origine. Le site rend la même chose à la publication (petite fonction d'aide).
- **La feuille du site décide** de ce que fait chaque réglage. Variable pour les valeurs continues, attribut pour les
  choix :

```css
/* Taille : chaque élément déclare sa taille de base dans --fs (ou width pour une photo). */
.texte { --fs: 19px; font-size: calc(var(--fs) * var(--triaina-taille, 100) / 100); }
.photo { width: calc(var(--triaina-taille, 100) * 1%); }               /* % de sa place normale */
.photo img { scale: calc(var(--triaina-zoom, 100) / 100); }            /* zoom dans le cadre (overflow: hidden) */
[data-triaina-police="titres"] { font-family: var(--font-titres); }    /* polices de la charte seulement */
[data-triaina-fond="marine"] { background: var(--marine); color: #fff; } /* couleur de texte lisible fournie */
```

- Taille appliquée par CSS `zoom` (agrandit un bloc avec tout son contenu) et position libre sur le même élément :
  divisez le décalage par le zoom pour qu'il reste en pixels d'écran, comme le fait l'aperçu pendant le glisser —
  `translate: calc(var(--triaina-x, 0px) * 100 / var(--zoom, 100)) …` avec `--zoom: var(--triaina-taille)`.
- Nom réservé **`taille`** (nombre avec `min` et `max`) : une **poignée** apparaît au coin de l'élément sélectionné ;
  la glisser change la taille (bornée), comme dans Webflow. Les autres réglages se font dans le panneau.
- Noms réservés **`largeur`** et **`hauteur`** (nombres avec `min` et `max`) : taille du **cadre** (un bloc de texte
  plus large, plus haut), pas du texte. Poignées au milieu du bord droit et du bord bas. `unit: px` : valeur en
  pixels (vide = la poignée part de la taille affichée) ; sinon en % de la taille d'origine. Un bloc centré (marges
  égales) grandit des deux côtés : le bord suit quand même le pointeur. La feuille du site décide :

```css
.texte[data-triaina-largeur] { max-width: calc(var(--triaina-largeur) * 1px); }
.texte[data-triaina-hauteur] { min-height: calc(var(--triaina-hauteur) * 1px); }
```
- Noms interdits (repères du CMS) : `item`, `list`, `offset`, `style`, `edit`. Appelez le champ-objet `apparence`
  (un bouton a souvent déjà un champ `style` : plein, contour…).

```yaml
- name: apparence
  label: Style
  type: object
  collapsed: true
  fields:
    # slider : curseur ; unit : affichée à côté de la valeur ; vide = réglage d'origine.
    - { name: taille, label: Taille, type: number, min: 60, max: 200, step: 5, unit: "%", slider: true }
    - { name: largeur, label: Largeur du bloc, type: number, min: 280, max: 1100, step: 10, unit: px, slider: true }
    - { name: hauteur, label: Hauteur minimale, type: number, min: 0, max: 900, step: 10, unit: px, slider: true }
    - { name: zoom, label: Zoom de la photo, type: number, min: 100, max: 250, step: 5, unit: "%", slider: true }
    - name: police
      label: Police
      type: select
      options: [{ value: titres, label: Police des titres }, { value: texte, label: Police du texte }]
    - name: fond
      label: Fond
      type: select
      # color : pastille affichée dans le panneau.
      options: [{ value: beige, label: Beige, color: "#f3eee6" }, { value: marine, label: Marine, color: "#141b33" }]
```

Bonnes pratiques : ne proposez que des choix compatibles avec la charte (polices chargées par le site, couleurs dont le
contraste est vérifié, bornes qui ne cassent pas la mise en page sur mobile — appliquez `taille` en `@media` si
besoin). Ce qui sort de ces réglages (nouvelle mise en page, nouvelle police…) passe par Claude Desktop sur le projet du
site, ou par l'agence.

### Ce que ça implique pour le modèle de contenu

Tout ce qu'on veut pouvoir dupliquer, déplacer ou supprimer est une **liste** dans `triaina.config.yml` :

```yaml
- name: boutons
  label: Boutons
  type: list
  summary: "{texte}"
  item:
    type: object
    fields:
      - { name: texte, label: Texte, type: string }
      - { name: lien, label: Lien, type: url }
      - name: style
        label: Style
        type: select
        options:
          - { value: plein, label: Plein }
          - { value: contour, label: Contour }
          - { value: clair, label: Clair (sur photo) }
          - { value: contour-clair, label: Contour clair (sur photo) }
```

- **Blocs** : pour déplacer librement titres, textes, boutons et images, la colonne de texte d'une section est une
  liste de blocs `{ type, … }` ; chaque champ déclare le type qui le concerne avec `when` (il n'apparaît dans le
  formulaire, et n'est exigé, que pour ce type) :

  ```yaml
  - name: contenu
    type: list
    summary: "{type} · {texte}"
    item:
      type: object
      fields:
        - { name: type, label: Bloc, type: select, options: [{ value: titre, label: Titre }, { value: texte, label: Texte }, { value: boutons, label: Boutons }, { value: image, label: Image }] }
        - { name: texte, label: Texte, type: richtext, when: { type: [titre, texte] } }
        - { name: image, label: Image, type: image, when: { type: image } }
        - { name: boutons, label: Boutons, type: list, when: { type: boutons }, item: { … même schéma de bouton … } }
  ```

  Toutes les sections qui utilisent le même schéma de blocs échangent leurs blocs (glisser-déposer d'une section à l'autre).
- Deux listes dont les éléments ont **la même forme** (mêmes champs, mêmes types) acceptent les dépôts de l'une à
  l'autre : utilisez le même schéma de bouton partout.
- Une liste de valeurs simples (ex. `sections: [hero, intro, galerie…]` = ordre des sections) se réordonne et se
  supprime, mais ne se duplique pas.
- Un élément dupliqué garde tous ses champs ; un champ caché `id` est rendu unique (`carte` → `carte-copie`).
- L'index d'un repère est celui **du contenu** : un élément non affiché (bouton sans lien, élément masqué pendant
  une saison) laisse un trou (`boutons.0`, `boutons.2`) ; le CMS décale les index, il ne renumérote pas à la position.
- Une liste n'est repérée **qu'une fois** par page (pas de second jeu de repères pour le menu mobile, un carrousel…).

## 3. Comment le CMS s'y prend

```
Navigateur (CMS)                                     Iframe isolée (page du site)
DocumentEditor ─ usePreviewBridge ── postMessage ──► public/triaina-preview.js
   valeurs du formulaire                               repère data-triaina / -item / -list
   structure.ts, clipboard.ts                          barre d'outils, glisser-déposer, double-clic
```

1. **Chargement** : `/apercu/<jeton>/…` sert la page du site (jeton signé, droits revérifiés à chaque requête),
   y injecte `triaina-preview.js`. Le script décrit la page (textes, images, repères) ; l'éditeur relie chaque
   élément à son champ (`src/lib/preview/match.ts`).
2. **Frappe** : l'éditeur envoie les valeurs modifiées, le script les applique à la page.
3. **Double-clic** : le script rend l'élément modifiable (`contenteditable`, collage en texte brut) et renvoie la
   valeur à chaque frappe ; l'éditeur la range dans le bon champ (et la bonne saison).
4. **Dupliquer / déplacer / supprimer / coller** : le script envoie une demande (« dupliquer `grill.boutons.0` ») ;
   l'éditeur modifie le contenu (`src/features/editor/visual/structure.ts`, `clipboard.ts`), puis renvoie
   l'opération à rejouer sur la page (clone du nœud, déplacement, retrait) ; le script renumérote les repères et
   redécrit la page ; l'éditeur refait les liaisons **sur les valeurs en cours**. « Annuler » rejoue l'inverse.
5. **Position libre** : au lâcher dans un espace vide, le script calcule le décalage (arrondi à 2 px, borné à
   ±1500 px) et l'envoie (`offset` : chemin du champ, x, y) ; l'éditeur vérifie que le chemin vient d'un repère
   `data-triaina-offset` de la page et que le champ est bien un objet `{ x: number, y: number }`, puis l'écrit.
   À chaque changement des valeurs (saisie, Annuler, Remettre en place), l'éditeur renvoie les positions à la page.
   Le placement libre n'est permis qu'en vue ordinateur, pour une personne qui a le droit d'écrire (`mode`).
6. **Style** : l'éditeur envoie à la page, pour chaque `data-triaina-style`, les variables à poser (`styles`) et, si
   le style a un réglage `taille`, `largeur` ou `hauteur` borné et que la personne peut écrire, les bornes des poignées ; au lâcher de la
   poignée, la page renvoie la valeur (`style`), que l'éditeur borne et écrit (annulable).
7. **Enregistrer** : seules les valeurs modifiées sont écrites (ordre des clés et format conservés), un commit au
   nom de la personne sur la branche suivie ; l'hébergeur republie.

Sécurité : l'iframe est isolée (CSP `sandbox`, aucune requête réseau, aucun formulaire, pas de cookies du CMS) ;
tout ce qu'elle envoie est vérifié (forme du message, chemins existants, liste modifiable) et le texte riche est
nettoyé côté serveur à l'enregistrement.

## 4. Vérifier un site

- `pnpm apercu:mesure <dossier du dépôt> [contenu]` (dans le CMS) : part des champs reliés, page par page.
- Dans le site : un contrôle automatique (ex. `npm run check:cms` du Beef Lodge) qui vérifie que chaque
  `data-triaina-item` a un index cohérent avec le contenu et que les `data-triaina` qu'il contient partent de son chemin.

## 5. Rendre un site « déplaçable partout » : la marche à suivre

À reproduire sur chaque site (c'est ce qui a été fait sur l'Hôtel Démo, le Beef Lodge et l'Hôtel Vernet) :

1. **Listes** : tout ce qu'on veut dupliquer, réordonner ou supprimer est une liste dans le contenu (boutons, cartes,
   photos, sections) ; la colonne de texte d'une section est une liste de **blocs** (`contenu: [{ type, … }]`, champs
   conditionnels `when`).
2. **Positions** : ajoutez `decalage { x, y }` au schéma de chaque élément qu'on veut pouvoir placer librement
   (bloc, bouton, image, carte), une seule fois dans le schéma partagé.
3. **Rendu** : sur chaque élément, posez `data-triaina-item`, `data-triaina` et `data-triaina-offset`, plus
   `style="--triaina-x:…;--triaina-y:…"` quand le décalage n'est pas nul (une petite fonction d'aide dans le gabarit,
   voir `offset()` dans `demo-site/build.mjs`).
4. **CSS** : la règle `@media (min-width: 992px) { [data-triaina-offset][style*="--triaina-"] { translate: … } }` dans la
   feuille du site.
5. **Contrôle** : le contrôle automatique du site (`npm run check:cms` ou équivalent) vérifie aussi que chaque
   `data-triaina-offset` désigne un champ `{ x, y }` déclaré et qu'il est rendu dans l'élément de liste qui le contient.
6. **Vérifier dans le CMS** : vue ordinateur, glisser un texte vers le haut dans un espace vide → il y reste ;
   enregistrer → commit avec `decalage: { x: 0, y: -40 }` ; vue mobile → la page est en colonne, inchangée.
