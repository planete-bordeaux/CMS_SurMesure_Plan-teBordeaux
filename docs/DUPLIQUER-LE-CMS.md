# Fonctionnement avec GitHub et duplication du CMS

## 1. Le principe

```
Personne qui édite ──► Triaina CMS (Railway) ──commit──► dépôt GitHub du site ──push──► hébergeur du site (Railway…)
                          │  base SQLite : comptes, sites, droits, journal, identifiants GitHub chiffrés
                          └─ lit le dépôt (triaina.config.yml, contenus, médias) et le statut de publication
```

- **Le contenu vit dans le dépôt du site** (JSON, YAML, Markdown + médias), jamais dans la base du CMS.
  `triaina.config.yml`, à la racine du dépôt, décrit ce qui est modifiable : le CMS en génère ses écrans.
- **Enregistrer = un commit** sur la branche suivie, au nom de la personne (auteur) via la *GitHub App* du CMS
  (API Git Data : blobs, arbre, commit, mise à jour de la branche). Seuls les champs modifiés sont réécrits.
- **L'hébergeur du site** republie à chaque commit ; le CMS lit le statut (checks, statuses, deployments) et
  affiche « Publication en cours… », « En ligne » ou « Échec ».
- **Historique et retour arrière** : l'historique du CMS est celui de Git (« Restaurer cette version » crée un
  nouveau commit). Le dépôt reste utilisable sans le CMS (un développeur, ou Claude Code, peut y travailler
  directement : le CMS relit la branche à chaque écran, bouton « Actualiser depuis GitHub » pour la config).
- **La GitHub App** n'a que les droits nécessaires (Contents en écriture, Metadata, Checks / Statuses /
  Deployments en lecture) et n'est installée **que sur les dépôts choisis**.

## 2. Ajouter un site au CMS existant (cas courant)

1. Le dépôt du site contient `triaina.config.yml` (exemples : [`demo-site/triaina.config.yml`](../demo-site/triaina.config.yml),
   dépôts Beef Lodge, Fermes de Marie, Vernet). Guides : [saisons](SAISONS.md), [édition visuelle](EDITION-VISUELLE.md).
2. L'hébergeur du site republie à chaque push sur la branche choisie ; `site.preview_url` pointe vers une adresse
   publique du site (sans mot de passe) : c'est elle que l'aperçu affiche.
3. CMS › **Connecter un site** › installer la GitHub App sur ce dépôt (*Only select repositories*) › choisir la
   branche (une branche de test d'abord) › **Vérifier le dépôt** (erreurs de config avec ligne et suggestion).
4. Les adresses de `triaina.config.yml` font foi ; Réglages du site permet de les remplacer au besoin.

## 3. Dupliquer le CMS (une instance séparée pour un client ou un groupe)

Une instance = le même code, sa propre base, ses propres comptes, sa propre GitHub App. Toutes les instances se
déploient depuis le même dépôt `TriainaFR/TriainaCMS` : une correction poussée sur `main` met tout le monde à jour
(ou épinglez une instance sur une branche de version, ex. `release`, pour choisir quand elle évolue).

1. **Railway** › *New project* › *Deploy from GitHub repo* › `TriainaFR/TriainaCMS` (le `Dockerfile` et
   `railway.json` du dépôt suffisent ; contrôle de santé `/api/sante`).
2. **Volume** monté sur `/data` (base SQLite `cms.db`). Activez des sauvegardes du volume.
3. **Variables** :

   | Variable | Rôle |
   |---|---|
   | `ADMIN_EMAIL`, `ADMIN_PASSWORD` | compte propriétaire (le mot de passe peut être retiré des variables une fois posé : il reste en base, haché) |
   | `BETTER_AUTH_SECRET` | sessions et signatures — 48 caractères aléatoires |
   | `SECRET_BOX_KEY` | chiffrement des identifiants GitHub en base — 48 caractères, **différente** du précédent |
   | `PREVIEW_ORIGIN` (conseillé) | second domaine du même service, réservé à l'aperçu (ex. `https://apercu.cms.client.fr`) |
   | `APP_URL` (facultatif) | adresse publique du CMS (déduite du domaine Railway sinon) |

   Générer un secret : `openssl rand -base64 48`. Ne les mettez jamais dans un dépôt.
4. **Domaine** : *Settings › Networking* (domaine Railway ou `cms.client.fr`, plus celui de l'aperçu).
5. **GitHub App de l'instance** : connecté en propriétaire, **Connecter un site › Créer l'application GitHub**
   (nommez-la d'après le client, ex. « Sibuet CMS »), puis installez-la sur les seuls dépôts du client.
6. **Sites** : branchez chaque dépôt (section 2). Couleur et logo par site (marque blanche) dans Réglages.

> Railway avec volume : l'ancien déploiement s'arrête avant que le nouveau démarre. Le CMS est conçu pour ne
> jamais refuser de démarrer pour un réglage non vital (avertissement dans les journaux à la place).

## 4. Pour aller plus loin

- Architecture du code : [`CLAUDE.md`](../CLAUDE.md) et le README (section « Architecture et développement »).
- Sécurité : [`docs/SECURITE.md`](SECURITE.md).
