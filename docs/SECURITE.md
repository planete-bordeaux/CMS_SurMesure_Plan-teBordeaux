# Sécurité du CMS : surface d'attaque et vérifications

Document de travail pour le test d'intrusion « white hat ». Le CMS est verrouillé (connexion e-mail + mot de passe) : un compte d'agence et des comptes clients invités site par site (voir README ›
Verrouiller le CMS). Tout ce qui suit décrit l'état à tester, pas des garanties.

## 1. Ce qui est exposé sans connexion

| Chemin | Rôle | Attendu |
|---|---|---|
| `/connexion` | formulaire e-mail + mot de passe | seule page publique d'interface |
| `/api/auth/sign-in/email` | connexion | limitation de débit par IP, blocage par adresse, réponse identique pour tout échec |
| `/api/auth/*` (autres) | Better Auth | inscription refusée (`disableSignUp`), pas de lien magique, pas d'accès démo |
| `/api/sante` | contrôle de santé | `{ "ok": true }` uniquement |
| `/api/github/setup`, `/api/github/manifest` | retours de la GitHub App | contrôler l'état/`state` et l'absence d'effet sans session |
| `/apercu/<jeton>/…` | pages d'un site, jeton signé | jeton lié à une personne et à un site, valable 1 à 2 h, droits revérifiés ; origine dédiée si `PREVIEW_ORIGIN` |
| `/design` | vitrine du design system | 404 en production |

Tout le reste exige une session (middleware, puis `requireSiteAccess` dans chaque page, action et route).

## 2. Contrôles en place

- Mots de passe : scrypt (Better Auth), 14 caractères minimum, liste de mots courants ; compte posé au démarrage
  depuis `ADMIN_PASSWORD_HASH` (jamais en clair en base ni dans les journaux).
- Liste autorisée (`AUTH_ALLOWED_EMAILS`, par défaut `ADMIN_EMAIL`) vérifiée à trois endroits : avant le mot de passe,
  à la création de la session, à chaque requête (`getActor`).
- Sessions : 12 h, cookie `HttpOnly` + `Secure` + `SameSite=Lax`, cache de cookie désactivé (révocation immédiate).
- En-têtes : CSP avec nonce, HSTS, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, COOP.
- Accès aux fichiers : `GuardedStore` (chemins confinés au schéma du site), HTML riche et SVG nettoyés, type MIME vérifié.
- Journal d'audit : connexions, échecs (`auth.failed`), modifications, suppressions de sites.

## 3. À tester en priorité (idées de scénarios)

1. **Authentification** : force brute (par IP, puis en tournant les IP : le blocage par adresse tient-il ?), énumération
   (corps, codes, délais de réponse), contournement de la limite via `X-Forwarded-For`/`X-Real-IP`, réutilisation d'un
   cookie après déconnexion ou changement de mot de passe, fixation de session, `Origin` manquant/falsifié (CSRF).
2. **Autorisation** : accès direct à `/api/sites/<site>/…` sans session ou avec une session expirée ; IDOR sur les
   identifiants de site, de média, de commit ; Server Actions appelées hors interface.
3. **Aperçu visuel** : jeton falsifié ou rejoué, accès à `/apercu` d'un autre site, SSRF via l'adresse d'aperçu
   (`preview.url`, redirections), évasion de l'iframe `sandbox`.
4. **Contenu** : XSS stocké via le HTML riche (Tiptap), SVG, noms de fichiers, YAML/JSON (injection de clés, `__proto__`),
   traversée de chemin dans `entryFilePath`/médias, fichiers PDF piégés.
5. **GitHub** : fuite de jetons d'installation, permissions de l'application, `state` du flux de création,
   écriture hors branche prévue.
6. **Configuration** : en-têtes réels derrière Railway, cookies, HSTS, `Server`/`X-Powered-By`, messages d'erreur,
   variables d'environnement exposées par erreur (`/api/sante`, pages d'erreur Next).
7. **Dépendances** : `pnpm audit`, versions de Next, Better Auth, libsql, sanitize-html, Tiptap.

## 3 bis. Plusieurs comptes, chacun avec ses projets

**Fait** (comptes clients, sans 2FA pour l'instant) : invitation depuis la page Membres → lien d'activation à usage unique
(jeton de 256 bits, seule son empreinte SHA-256 est en base, 7 jours, remplacé à chaque nouveau lien, page
`/invitation/<jeton>` sans référent ni indexation), mot de passe choisi par la personne (règles du compte d'agence),
connexion autorisée tant que le compte a accès à au moins un site, déconnexion immédiate au retrait du dernier site,
nouveau lien refusé si la personne a des sites dans une autre organisation. Tests : `tests/accounts.test.ts`.

Reste, dans l'ordre :

1. **Double authentification (TOTP)** : d'abord pour l'agence, puis proposée aux clients (choix du 2026-10-21 : comptes
   clients ouverts sans 2FA pour commencer).
2. **Un rôle d'administrateur par site** : aujourd'hui `admin`/`owner` n'existent qu'au niveau de l'agence (donc sur TOUS
   les sites) et un membre de site ne peut être qu'éditeur ou lecteur. Ajouter `admin` à `site_member`
   (config, réglages, membres de CE site seulement).
3. **Désactiver un compte** sans le retirer de ses sites, et liste des comptes de l'agence dans le CMS plutôt qu'en
   variable d'environnement.
4. **Isolation** : `tests/isolation.test.ts` prouve qu'un site n'est jamais lu depuis un autre ; l'étendre à chaque nouveau
   rôle (éditeur du site A, administrateur du site A, agence) et à chaque route.
5. **GitHub** : une installation de la GitHub App donne accès à tous les dépôts de son compte ; limiter les dépôts
   connectables à ceux que la personne a le droit de choisir.

## 4. Limites connues (à discuter avant le test)

- Pas d'authentification à deux facteurs (choix actuel). C'est la première amélioration à envisager : une application
  TOTP (plugin `twoFactor` de Better Auth) sans passer par l'e-mail.
- Blocage après échecs : 5 échecs par IP et par adresse sur 15 min bloquent cette IP. Au-delà de 10 échecs toutes IP
  confondues, les tentatives des appareils inconnus passent une par une avec un délai croissant (plafonné à 15 s, file
  bornée) au lieu d'un blocage total ; un appareil déjà connecté (cookie signé « appareil connu ») n'est pas ralenti.
  Les pics sont journalisés (`auth.attack`). Un attaquant qui falsifie `X-Real-IP` contourne le seuil par IP mais reste
  soumis au ralentissement global ; il ne peut plus verrouiller le propriétaire.
- Limitation de débit par IP stockée en base (suffisant pour un compte unique ; à revoir avec plusieurs comptes).
- L'adresse IP du client dépend des en-têtes du proxy (Railway : `X-Real-IP`) ; le blocage par adresse e-mail est le
  filet de sécurité si ces en-têtes étaient falsifiés.
- Les sites connectés par dépôt **local** sont désactivés en production (`ALLOW_LOCAL_REPOS`).
