import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Secrets du CMS au démarrage :
 * - BETTER_AUTH_SECRET : sessions et signatures (jetons d'aperçu, états GitHub) ;
 * - SECRET_BOX_KEY : chiffrement des secrets en base (identifiants de la GitHub App), DISTINCTE de la précédente.
 *
 * En ligne (production), ils viennent des variables de l'hébergeur et ne sont jamais générés sur le volume de la base :
 * une copie du volume donnerait sinon la base ET de quoi la déchiffrer. Seule exception, transitoire : un ancien
 * BETTER_AUTH_SECRET déjà écrit sur le volume est repris (avec un avertissement) pour ne pas déconnecter tout le monde
 * ni perdre les secrets chiffrés avec lui (ils sont re-scellés avec SECRET_BOX_KEY à la première lecture).
 * Hors ligne (Docker local), les deux sont générés sur le volume comme avant.
 *
 * Une SECRET_BOX_KEY absente ou invalide n'arrête JAMAIS le démarrage : sur Railway, un service avec volume
 * s'arrête avant que le nouveau démarre, un refus de démarrer met donc le CMS hors ligne. Le CMS démarre alors en
 * mode dégradé (avertissement) : les secrets existants restent lisibles, aucun nouveau secret n'est enregistré.
 * Seul BETTER_AUTH_SECRET reste indispensable (sans lui, aucune session possible).
 */
export function resolveSecrets({ env, dataDir, production }) {
  const missing = [];
  const warnings = [];
  const fromFile = (name) => {
    const file = join(dataDir, name);
    return existsSync(file) ? readFileSync(file, "utf8").trim() : null;
  };
  const generate = (name) => {
    const file = join(dataDir, name);
    if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString("base64"), { mode: 0o600 });
    return readFileSync(file, "utf8").trim();
  };

  if (!env.BETTER_AUTH_SECRET) {
    const legacy = fromFile(".auth-secret");
    if (legacy) {
      env.BETTER_AUTH_SECRET = legacy;
      if (production) warnings.push("BETTER_AUTH_SECRET vient d'un fichier du volume : copiez sa valeur dans les variables de l'hébergeur (README › Railway).");
    } else if (!production) env.BETTER_AUTH_SECRET = generate(".auth-secret");
  }
  if (!env.SECRET_BOX_KEY && !production) env.SECRET_BOX_KEY = generate(".secret-box-key");

  if (!env.BETTER_AUTH_SECRET) missing.push("BETTER_AUTH_SECRET (secret de 32 caractères minimum, dans les variables de l'hébergeur)");
  else if (env.BETTER_AUTH_SECRET.length < 32) warnings.push("BETTER_AUTH_SECRET est trop court (32 caractères minimum) : remplacez-le dans les variables de l'hébergeur.");

  const degraded = "Le CMS démarre sans chiffrement dédié : les identifiants GitHub déjà enregistrés restent lisibles, mais aucun nouveau secret ne sera enregistré.";
  const howTo = "Ajoutez SECRET_BOX_KEY dans les variables de l'hébergeur (32 caractères minimum, ex. « openssl rand -base64 48 »), différente de BETTER_AUTH_SECRET.";
  let problem = null;
  if (!env.SECRET_BOX_KEY) problem = "SECRET_BOX_KEY absente.";
  else if (env.SECRET_BOX_KEY.length < 32) problem = "SECRET_BOX_KEY trop courte : ignorée.";
  else if (env.SECRET_BOX_KEY === env.BETTER_AUTH_SECRET) problem = "SECRET_BOX_KEY identique à BETTER_AUTH_SECRET : ignorée.";
  if (problem) {
    delete env.SECRET_BOX_KEY;
    warnings.push(`${problem} ${degraded} ${howTo}`);
  }
  return { missing, warnings };
}
