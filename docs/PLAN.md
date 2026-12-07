# Triaina CMS — Plan V0

## 0. Constats

- Le dossier `CMS Triaina` est vide. On part de zéro.
- Outils : Node 24 (OK) et git installés. Pas de pnpm (activation par `corepack enable pnpm`), pas de `gh`.
- Le chemin contient une espace finale (`Site Web /`). Tous les scripts mettent les chemins entre guillemets ; c'est noté dans CLAUDE.md.
- `B Signature/hotel-vernet-webflow` utilise déjà Pages CMS avec exactement ce modèle (`content/pages/{fr,en,ar}/*.json`, `textes[]` {id, zone, type, mots, texte}, `images[]`, `reglages.json`). Ce qu'on en tire :
  1. **N'écrire que les champs modifiés.** Les valeurs non touchées restent identiques à l'octet près : pas de normalisation Tiptap, diffs Git propres.
  2. **Texte riche « inline ».** Certaines valeurs sont `À PROPOS DE<br><em>…</em>`, sans `<p>`. L'éditeur ne doit pas ajouter de `<p>` si l'original n'en avait pas. Sinon on casse les `<h1>` du site.
  3. **Sens d'écriture.** Les champs d'une langue RTL (ar) s'affichent en `dir="rtl"`.
  4. **Bonus `.pages.yml`.** C'est un vrai cas de migration : les tests de l'adaptateur partent de ce fichier.
- Charte Triaina (site refonte) : bleu `#2563EB` (contraste 5,2:1 sur blanc, AA) et marine `#0B1428`. Le bleu sert d'accent par défaut et le marine teinte le thème sombre.

## 1. Choix techniques

| Sujet | Choix | Pourquoi |
|---|---|---|
| Framework | Next.js 15.5, React 19, TS strict | Imposé. Next 16 existe, on reste sur 15. |
| Base de données | Drizzle + **libsql** (fichier `.data/cms.db`) | API asynchrone comme D1. Pas de transactions interactives (on utilise `db.batch`, que D1 accepte aussi). Schéma `sqlite-core` réutilisable tel quel sur D1 ; portage Postgres mécanique (ids texte, dates en ms). |
| Authentification | Better Auth + plugin `magicLink` avec `disableSignUp` | Seules les adresses invitées reçoivent un lien. La réponse est identique dans tous les cas, donc pas d'énumération des comptes. Pas de plugin « organization » : nos rôles sont par site, dans des tables maison. |
| E-mail | Brevo via `fetch` (pas de SDK) | En dev : lien dans la console, plus une boîte de dev lisible par Playwright. |
| GitHub | `@octokit/rest` + `@octokit/auth-app` | Compatibles Workers (clé PKCS#8). |
| Git local | `git` via `execFile` | Aucune bibliothèque. |
| SHA | SHA blob Git calculé en JS (`sha1("blob <n>\0"+contenu)`) | Même identifiant en local et sur GitHub. |
| YAML | `yaml` (API Document) | Garde commentaires et ordre des clés. `LineCounter` donne les numéros de ligne du rapport d'erreurs. |
| Validation | zod v4 + locale `fr` + messages maison | |
| HTML riche | `sanitize-html` côté serveur | Liste blanche : p, br, strong, em, a[href sûr], ul, ol, li, h2, h3, blockquote. |
| SVG | nettoyage côté serveur | Retire `script`, `on*`, `foreignObject`, `href` en `javascript:`. |
| MIME | signatures binaires maison (jpeg, png, webp, gif, avif, svg, pdf) | Une quarantaine de lignes au lieu de `file-type`. |
| Thème | cookie + classe sur `<html>` rendue côté serveur | Pas de `next-themes`, pas de script inline, compatible avec la CSP à nonce. |
| Traduction | dictionnaire typé `i18n/fr.ts` + `t()`, `Intl` pour les dates | Pas de next-intl en V0 ; remplaçable plus tard. |
| Listes réordonnables | `Reorder` de motion + boutons monter/descendre | Pas de lib de glisser-déposer en plus ; accessible au clavier. |
| WebP | canvas natif | Safari ne sait pas encoder en WebP : on charge `@jsquash/webp` à la demande dans ce cas. |
| Dates | `<input type="date">` natif stylé | Excellent sur iPhone, pas de react-day-picker. |
| Tableaux | TanStack Table v9 | |
| Format markdown | frontmatter + corps édité dans Tiptap, converti avec `@tiptap/markdown` | |

## 2. Architecture

```
Navigateur ──► middleware (en-têtes de sécurité, nonce CSP, redirection si pas de cookie de session)
          ──► page RSC / Server Action / Route Handler
                └─► DAL : requireSiteAccess(siteId, permission)   ← chaque requête, chaque action
                      └─► services/* (reçoivent un `actor` explicite ; testables sans Next)
                            └─► GuardedStore (garde-fou des chemins, schéma du site)
                                  ├─► LocalStore  (fs + git, dev et démo)
                                  └─► GitHubStore (Trees/Blobs en lecture, Git Data API en écriture)
```

```ts
interface ContentStore {
  head(): Promise<{ sha: string; date: string }>;
  list(dir: string): Promise<FileEntry[]>;                     // { path, sha, size }
  read(path: string, ref?: string): Promise<StoredFile | null>; // { path, sha, bytes }
  commit(input: {
    message: string;
    author: { name: string; email: string };
    changes: Array<{ path: string; bytes: Uint8Array } | { path: string; delete: true }>;
    expected: Record<string, string | null>;                   // SHA attendu par fichier → ConflictError
  }): Promise<{ sha: string; date: string }>;
  log(q: { paths?: string[]; limit: number; cursor?: string }): Promise<CommitSummary[]>;
  commitDetail(sha: string): Promise<CommitDetail>;            // fichiers modifiés + parent
  deployStatus(sha: string): Promise<DeployStatus>;            // pending | success | failure | unknown, + url
}
```

### Enregistrement d'un fichier

1. Le client envoie `{ path, baseSha, patch }`, où `patch` ne contient que les champs modifiés.
2. Côté serveur :
   - vérification des droits ;
   - validation par un zod construit à partir des champs de la config ;
   - nettoyage du HTML riche ;
   - relecture du fichier.
3. Si le SHA a changé, le serveur répond « conflit » avec la version distante.
4. Sinon, on fusionne dans l'objet brut :
   - les clés inconnues sont conservées, l'ordre des clés aussi ;
   - les éléments de liste gardent leurs clés inconnues grâce à une clé d'origine interne.
5. Sérialisation au format d'origine : indentation détectée, retour à la ligne final, CRLF conservé.
6. Commit : l'auteur est la personne qui modifie, le committer est « Triaina CMS ». Puis journal d'audit.
7. Le serveur renvoie le nouveau SHA ; le badge de publication démarre.
8. Sur GitHub, si la mise à jour de la ref est refusée (autre commit entre-temps) :
   - nos fichiers n'ont pas changé : on reconstruit l'arbre sur la nouvelle tête et on réessaie ;
   - sinon : conflit.

### Conflits

Comparaison à trois versions (base, mienne, leur), champ par champ :
- ce qui ne se chevauche pas fusionne automatiquement ;
- l'écran propose « garder ma version », « garder la leur », ou un choix champ par champ pour les champs modifiés des deux côtés.

### Statut de publication

- **GitHub :** lecture des check runs et du combined status du commit → « Publication en cours… », « En ligne » ou « Échec », avec le lien `details_url` / `target_url`. Le client interroge toutes les 4 s tant que c'est en cours, via une route protégée.
- **Démo locale :**
  - un hook `post-commit` du dépôt de démo lance un mini-build statique sans dépendance ;
  - il écrit l'état dans `.git/triaina-deploy.json`.
  - La démo client complète tourne donc en local : enregistrer → publication en cours → en ligne → voir le site. Le CMS ne connaît toujours pas le framework.

### Cache

- Les blobs sont immuables : cache mémoire LRU indexé par SHA.
- L'arbre est mis en cache par SHA de tête. Sur GitHub, la tête est lue par requête conditionnelle (ETag), ce qui ne consomme pas de quota.
- L'index de recherche ⌘K est calculé par site et par SHA de tête.

## 3. Modèle de données

```
── Better Auth ─────────────────────────────────────────────────────────────
user                 id, name, email (unique), emailVerified, image, createdAt, updatedAt
session              id, userId, token, expiresAt, ipAddress, userAgent, createdAt, updatedAt
account              (requis par Better Auth, inutilisé en V0)
verification         id, identifier, value, expiresAt        ← jetons de lien magique (15 min, usage unique)
rate_limit           key, count, lastRequest                 ← limitation de débit stockée en base

── Triaina CMS ─────────────────────────────────────────────────────────────
organization         id, name, slug (unique), logoUrl, createdAt
organization_member  id, organizationId, userId, role ('owner'|'admin'), createdAt       unique(org, user)
site                 id, organizationId, slug (unique/org), name, url, previewUrl, logoUrl, accentColor,
                     storeKind ('local'|'github'), localPath, repoOwner, repoName, branch,
                     installationId, configPath, headSha, headAt, deployState, deployUrl,
                     createdAt, updatedAt, archivedAt
site_member          id, siteId, userId, role ('editor'|'viewer'), invitedById, createdAt  unique(site, user)
github_installation  id (installation_id GitHub), organizationId, accountLogin, accountType, createdAt
audit_log            id, organizationId, siteId?, actorId?, action, target, commitSha?, meta (JSON),
                     ip, createdAt                            index (siteId, createdAt), (organizationId, createdAt)
```

- **Invitation :** on crée l'utilisateur s'il n'existe pas, puis le membre du site, puis on envoie un e-mail « X vous invite à modifier Hôtel Démo » qui contient directement un lien magique. Le statut « En attente » correspond à `emailVerified = false`. Retirer quelqu'un = supprimer la ligne `site_member` et révoquer ses sessions.
- **Premier compte :** `pnpm db:seed` crée l'organisation Triaina et le propriétaire indiqué par `SEED_OWNER_EMAIL`.

### Droits (vérifiés côté serveur)

| Permission | owner | admin | editor (ses sites) | viewer (ses sites) |
|---|:-:|:-:|:-:|:-:|
| Lire contenus, médias, historique | ✓ | ✓ | ✓ | ✓ |
| Modifier contenus, médias, restaurer | ✓ | ✓ | ✓ | — |
| Membres (inviter, rôle, retrait) | ✓ | ✓ (pas les owners) | — | — |
| Connecter ou régler un site | ✓ | ✓ | — | — |
| Modifier `triaina.config.yml` | ✓ | ✓ | — | — |
| Organisation, admins | ✓ | — | — | — |

Journal d'audit : `auth.sign_in`, `content.update`, `content.create`, `content.delete`, `content.restore`, `conflict.resolve`, `media.upload`, `media.delete`, `member.invite`, `member.role`, `member.remove`, `site.connect`, `site.update`, `config.update`.

## 4. Format de configuration (`triaina.config.yml`)

- **Racine :** `site` (name, url, preview_url, locales), `media` (dir, public_path, max_size_mb, accept), `content[]`.
- **Entrée de contenu :**
  - `type` : `collection` ou `file` ;
  - `path` : peut contenir `{locale}`, limité aux langues déclarées ;
  - `format` : `json`, `yaml` ou `md` ;
  - options : `label_field`, `create`, `delete`, `fields` ;
  - `view.columns` et `view.sort` pour la liste ; par défaut, la colonne est `label_field`.
- **Champs :** les 15 types du brief.
- **Options communes :** label, description, required, readonly, hidden, default, placeholder, min, max, pattern.
- **Options propres à un type :**
  - `select.options` ;
  - `image` et `file` : `accept` ;
  - `list` : `summary: "{zone}"` pour le titre d'un élément replié, `min`, `max` ;
  - `richtext.inline`, détecté automatiquement si absent.
- **Format `md` :** le frontmatter porte les champs, et le corps est exposé comme un champ réservé `body` (richtext converti en markdown).
- **Rapport d'erreurs :** en français, avec numéro de ligne et suggestion. Exemple :
  `ligne 14 · content › pages › fields › 2 › type — Type de champ inconnu « texte ». Vouliez-vous dire « text » ? Types acceptés : string, text, richtext…`
- **Garde-fou des chemins :**
  - normalisation POSIX ;
  - refus de `..`, des chemins absolus, des `\`, de l'octet nul, de `.git/`, de `.github/` et du fichier de config (sauf owner ou admin) ;
  - le chemin doit correspondre à un fichier déclaré, une entrée de collection (bonne extension, langue connue) ou un fichier du dossier média.
  - Le garde-fou est appliqué dans le décorateur `GuardedStore` : aucun accès ne le contourne.

## 5. Arborescence

```
CMS Triaina/
├─ CLAUDE.md · README.md · .env.example · docs/PLAN.md
├─ package.json · pnpm-lock.yaml · tsconfig.json · eslint.config.mjs · next.config.ts
├─ drizzle.config.ts · vitest.config.ts · playwright.config.ts · components.json
├─ drizzle/                      migrations SQL générées
├─ scripts/                      db-seed.ts · demo-init.ts (copie + historique fictif) · demo-serve.ts
├─ demo-site/                    sources du dépôt « Hôtel Démo » (fr/en)
│  ├─ triaina.config.yml
│  ├─ content/pages/{fr,en}/*.json      accueil, chambres, restaurant, spa, contact (json)
│  ├─ content/chambres/{fr,en}/*.md     collection markdown (create/delete, select, number, boolean)
│  ├─ content/reglages.json · content/offres.yml
│  ├─ site/assets/medias/…              webp, logo svg, carte du restaurant pdf
│  └─ build.mjs · templates/            mini-générateur statique (démo de publication)
├─ e2e/                          parcours Playwright
├─ .data/ (ignoré par git)       cms.db · repos/hotel-demo (dépôt git de démo)
└─ src/
   ├─ app/
   │  ├─ (public)/connexion/page.tsx · connexion/verifier/page.tsx
   │  ├─ (app)/layout.tsx                     session, thème, palette ⌘K
   │  ├─ (app)/page.tsx                       accueil agence
   │  ├─ (app)/sites/nouveau/page.tsx         connexion d'un site
   │  ├─ (app)/sites/[site]/layout.tsx        barre latérale, accent du site
   │  ├─ (app)/sites/[site]/page.tsx          tableau de bord
   │  ├─ (app)/sites/[site]/contenu/[name]/page.tsx             liste (collection) ou éditeur (file)
   │  ├─ (app)/sites/[site]/contenu/[name]/[...entry]/page.tsx  éditeur d'une entrée
   │  ├─ (app)/sites/[site]/medias · historique · historique/[sha] · membres · reglages
   │  ├─ design/page.tsx                      vitrine du design system
   │  └─ api/  auth/[...all] · sites/[site]/medias/[...path] (proxy, ETag = SHA)
   │           sites/[site]/statut · sites/[site]/recherche · github/setup · dev/mailbox (dev/test)
   ├─ components/ui/             shadcn/Radix, retouchés aux tokens
   ├─ components/app/            sidebar, command-palette, save-bar, status-badge, site-card, empty-states/
   ├─ features/editor/           fields/* (1 composant par type), form, previews (Google, social), conflict, draft
   ├─ features/{media,history,members,sites}/
   ├─ lib/config/                schema.ts · parse.ts · report.ts · paths.ts · pages-cms.ts (bonus)
   ├─ lib/content/               formats/{json,yaml,markdown}.ts · merge.ts · diff.ts · validate.ts · search.ts
   ├─ lib/store/                 types.ts · guard.ts · guarded-store.ts · local-store.ts · github-store.ts · blob-sha.ts
   ├─ lib/github/                app.ts (JWT, jetons d'installation en cache) · checks.ts
   ├─ lib/auth/                  auth.ts · client.ts · mailer.ts (Brevo | console) · emails/
   ├─ lib/db/                    schema.ts · auth-schema.ts · client.ts
   ├─ lib/security/              permissions.ts · sanitize-html.ts · sanitize-svg.ts · mime.ts · filename.ts · csp.ts
   ├─ lib/i18n/                  fr.ts · index.ts
   ├─ server/                    dal.ts · services/*.ts · actions/*.ts ('use server', enveloppes minces)
   └─ styles/                    tokens.css · globals.css
```

Les URL de l'interface sont en français (`/sites/hotel-demo/contenu/pages/fr/accueil`) ; le code est en anglais, les commentaires en français.

## 6. Design system

- **Tokens** (variables CSS exposées à Tailwind v4 via `@theme inline`) :
  - neutres en OKLCH légèrement chauds en clair (fond « papier » `#FBFAF9`, surfaces blanches, bordures à 6 %), teintés marine en sombre (`#0B1428` → `#0E1116`) ;
  - couleurs sémantiques : success, warning, danger, info ;
  - rayons 6 / 8 / 12 / 16 ;
  - trois niveaux d'ombre discrète, plus des ombres propres au thème sombre ;
  - espacements sur une grille de 4 px ;
  - mouvement : 150 / 200 / 250 ms, `cubic-bezier(.22,1,.36,1)`, et durées à zéro sous `prefers-reduced-motion`.
- **Typographie :**
  - interface en Geist Sans, taille de base 14 px, lignes serrées façon Linear ;
  - chemins et SHA en Geist Mono ;
  - grands titres en Instrument Serif (accueil, en-têtes de page, états vides).
- **Marque blanche :**
  - `--accent` défini par site ;
  - `--accent-foreground` choisi côté serveur (blanc ou encre) pour garantir un contraste AA ;
  - teintes dérivées par `color-mix(in oklch, …)` ;
  - `--accent-text` assombri si besoin pour les liens sur fond clair ;
  - un test unitaire vérifie ces contrastes.
- **Composants de la page `/design`** (chacun côte à côte en clair et en sombre, avec un sélecteur d'accent pour montrer la marque blanche et un aperçu mobile) :
  - Button (6 variantes × 3 tailles, état de chargement) et Kbd ;
  - Input, Textarea, Select, Switch, Checkbox, RadioGroup ;
  - Field (libellé, aide, compteur, erreur) ;
  - Badge et StatusBadge (publication) ;
  - Avatar, Card, Tabs, Accordion (sections repliables), Dialog, Sheet, Popover, DropdownMenu, Tooltip ;
  - Table, Skeleton, Toast (sonner), Command (⌘K), Breadcrumbs, élément de sidebar ;
  - SaveBar (modifié / enregistrement / publié), aperçus Google et réseaux sociaux ;
  - pastille de couleur, zone de dépôt ;
  - six illustrations SVG originales pour les états vides.
- **Accès à `/design` :** libre en dev, réservé à l'agence en production.

## 7. Écrans

Tous les écrans du brief (1 à 9). Choix transverses :

- **Mobile :**
  - la sidebar devient un tiroir ;
  - le panneau de droite de l'éditeur devient un onglet « Aperçu » ;
  - la barre d'enregistrement se colle en bas (zone de sécurité iOS) ;
  - cibles tactiles de 44 px minimum.
- **Éditeur :**
  - brouillon dans `localStorage`, indexé par site, chemin et SHA, puis « Un brouillon non enregistré existe — Restaurer / Ignorer » ;
  - alerte `beforeunload`, plus un garde sur les liens internes quand il y a des modifications ;
  - ⌘S pour enregistrer.
- **Aperçu Google :** tronqué au pixel comme Google (mesure canvas en Arial : 580 px pour le titre, 920 px pour la description), avec un indicateur 50–60 et 140–160 caractères.
- **Médiathèque :**
  - usages calculés en cherchant le `public_path` dans tous les contenus, mis en cache par SHA de tête ;
  - suppression proposée seulement si le média n'est pas utilisé.
- **Historique :**
  - diff lisible par champ, avec les libellés de la config (« SEO › Balise title : ancien → nouveau ») et le HTML affiché en texte ;
  - « Restaurer cette version » crée un commit « Restauration de … à la version du … ».

## 8. Sécurité

- **En-têtes (middleware) :**
  - CSP avec nonce (`script-src 'self' 'nonce-…' 'strict-dynamic'`, `img-src 'self' blob: data:`, `frame-ancestors 'none'`) ;
  - HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`.
- **Cookies :** httpOnly, secure en production, sameSite=lax.
- **CSRF :**
  - les Server Actions vérifient déjà l'origine (Next) ;
  - les routes qui modifient vérifient `Origin` ;
  - Better Auth utilise `trustedOrigins`.
- **Limitation de débit :** Better Auth sur `/sign-in/magic-link` (par IP), plus une limite par adresse e-mail (5 par heure).
- **Secrets :** clé et jetons GitHub uniquement côté serveur (`server-only`). Jetons d'installation en cache mémoire jusqu'à 5 min avant expiration.
- **Uploads :**
  - vrai type MIME par signature ;
  - taille maximale lue dans la config ;
  - noms de fichiers assainis (translittération, kebab-case, suffixe anti-collision) ;
  - SVG nettoyés.
- **Médias de dépôts privés :** servis par un proxy authentifié, pour qu'aucune URL GitHub n'arrive au client.

## 9. Tests

- **Vitest (unitaires) :**
  - config : validation et rapport (lignes, suggestions) ;
  - garde-fou des chemins (cas malveillants) ;
  - fusion et conservation du format (JSON, YAML, markdown ; octets identiques quand rien ne change) ;
  - diff, y compris à trois versions ;
  - SHA blob Git ;
  - LocalStore sur des dépôts git temporaires ;
  - nettoyage HTML et SVG, détection MIME, noms de fichiers ;
  - contrastes d'accent ;
  - GitHubStore avec l'API simulée (création des blobs, de l'arbre, du commit, de la ref ; refus non fast-forward).
- **Isolation (Vitest, vraie base SQLite temporaire) :** l'éditeur du site A reçoit « refusé » en lecture, en écriture, sur les médias, l'historique, le statut et la recherche du site B. Le viewer ne peut pas écrire. L'admin ne peut pas toucher aux owners.
- **Playwright :**
  - parcours : connexion (lien lu dans la boîte de dev) → accueil → site → modifier une page → enregistrer → publication → historique → restaurer ;
  - conflit simulé ;
  - envoi d'un média ;
  - le tout en desktop et en mobile, sur une copie jetable du dépôt de démo.

## 10. Livraison par étapes (validation à chaque étape)

Chaque étape se termine par `pnpm lint`, `pnpm typecheck` et `pnpm test` au vert, une vérification dans le navigateur (clair, sombre, mobile), puis de petits commits.

1. **Socle et design system :**
   - git init (branche main), pnpm par corepack ;
   - Next 15 + Tailwind v4 + shadcn, ESLint, Vitest ;
   - tokens, polices, thèmes, composants, page `/design` ;
   - CLAUDE.md, `.env.example`, `docs/PLAN.md` (ce plan).
2. **Config, stockage local et démo :** parseur et validateur de config, garde-fou, formats, fusion, `LocalStore`, `/demo-site` (fr/en, pages, réglages, médias, historique fictif, mini-build) et tests.
3. **Comptes et droits :** schéma Drizzle et migrations, Better Auth (lien magique, Brevo, console), seed, écran de connexion, DAL et permissions, organisations, sites, membres, audit, tests d'isolation.
4. **Contenus :** accueil agence, tableau de bord, listes, éditeur (15 types, aperçus, brouillons), enregistrement, conflits.
5. **Médias :** médiathèque (grille, dépôt, WebP, fiche, usages, sélecteur depuis un champ).
6. **Historique :** timeline, diff par champ, restauration.
7. **GitHub :** `GitHubStore`, GitHub App (installation, choix du dépôt et de la branche, rapport de config), statut de publication.
8. **Finitions et livraison :**
   - palette ⌘K complète, raccourcis, états vides, audit accessibilité et responsive ;
   - parcours Playwright ;
   - README (installation, GitHub App pas à pas, déploiement OpenNext/Vercel) ;
   - bonus `.pages.yml`.

## 11. Points à valider

1. **pnpm :** j'active pnpm avec `corepack enable pnpm` (modifie `/usr/local/bin`).
2. **Dépôt de démo :**
   - les sources sont versionnées dans `/demo-site` ;
   - `pnpm demo:init` les copie dans `.data/repos/hotel-demo` (ignoré par git) avec un historique fictif de plusieurs auteurs ;
   - un mini-build et `pnpm demo:serve` (port 4321) simulent l'hébergeur.
3. **Photos de la démo :** je produis des visuels originaux libres de droits, ou vous me fournissez des photos utilisables.
4. **Accent par défaut :** bleu Triaina `#2563EB`.
