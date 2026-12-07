/**
 * Démarrage en ligne (Railway, Docker) : réglages par défaut, vérifications, base, puis serveur.
 *
 * - Données sur le volume (/data s'il existe) : base SQLite, secret de session, dépôts de démo.
 * - APP_URL déduite du domaine Railway si elle n'est pas fournie.
 * - BETTER_AUTH_SECRET généré une fois et gardé sur le volume s'il n'est pas fourni.
 * - PREPROD_PASSWORD : mode pré-production. Tout le CMS est protégé par ce mot de passe
 *   (demandé par le navigateur), et, derrière : connexion d'un clic avec les comptes de
 *   démonstration, Hôtel Démo et Bistrot Démo avec leur hébergeur simulé, liens de connexion
 *   affichés à l'écran (pas besoin de Brevo).
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { resolveSecrets } from "./lib/secrets.mjs";

const env = process.env;
const dataDir = env.DATA_DIR ?? (existsSync("/data") ? "/data" : ".data");
mkdirSync(dataDir, { recursive: true });

env.DATABASE_URL ||= `file:${join(dataDir, "cms.db")}`;
// Sur Railway, une APP_URL locale (variable « suggérée » reprise de .env.example) casse la connexion : Better Auth
// refuse alors l'origine réelle (« Invalid origin »). On la remplace par le domaine public.
if (env.RAILWAY_PUBLIC_DOMAIN && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(env.APP_URL ?? "")) {
  console.warn(`! APP_URL=${env.APP_URL} ignorée en ligne : https://${env.RAILWAY_PUBLIC_DOMAIN} utilisée. Corrigez ou supprimez cette variable.`);
  delete env.APP_URL;
}
if (!env.APP_URL && env.RAILWAY_PUBLIC_DOMAIN) env.APP_URL = `https://${env.RAILWAY_PUBLIC_DOMAIN}`;
// Secrets : en ligne, ils viennent des variables de l'hébergeur, jamais générés à côté de la base (voir scripts/lib/secrets.mjs).
const production = env.NODE_ENV === "production" || Boolean(env.RAILWAY_ENVIRONMENT);
const secrets = resolveSecrets({ env, dataDir, production });
secrets.warnings.forEach((message) => console.warn(`! ${message}`));

// Connexion : « password » (défaut en ligne) = e-mail + mot de passe, un seul compte (ADMIN_EMAIL), aucun lien par
// e-mail, aucun accès démo. « link » (AUTH_MODE=link) = ancien fonctionnement (liens magiques, pré-production).
const authMode = env.AUTH_MODE === "link" ? "link" : "password";
env.AUTH_MODE = authMode;
if (authMode === "password" && env.PREPROD_PASSWORD?.trim()) {
  console.warn("! PREPROD_PASSWORD est ignoré : le CMS est verrouillé par e-mail + mot de passe (AUTH_MODE=password). Retirez cette variable.");
  delete env.PREPROD_PASSWORD;
}
const preprod = authMode === "link" && Boolean(env.PREPROD_PASSWORD?.trim());
if (preprod) {
  env.ENABLE_DEMO_LOGIN ??= "true";
  env.ENABLE_DEV_MAILBOX ??= "true";
  env.ALLOW_LOCAL_REPOS ??= "true";
  env.SEED_DEMO ??= "true";
  env.DEMO_ROOT ??= join(dataDir, "repos");
  env.DEMO_HOST_PORT ??= "4321";
  env.DEMO_HOST_URL ??= `http://127.0.0.1:${env.DEMO_HOST_PORT}`;
  env.TRIAINA_MAILBOX ??= join(dataDir, "mailbox.json");
}
if (authMode === "password") {
  env.SEED_OWNER_EMAIL = env.ADMIN_EMAIL?.trim().toLowerCase() ?? "";
  env.SEED_OWNER_NAME = env.ADMIN_NAME?.trim() || "Lucas Lecoq";
  // Rien d'ouvert par défaut en mode verrouillé : ni démos, ni dépôts locaux, ni boîte aux lettres de développement.
  for (const flag of ["ENABLE_DEMO_LOGIN", "ENABLE_DEV_MAILBOX", "SEED_DEMO"]) delete env[flag];
} else env.SEED_OWNER_EMAIL ||= "agence@triaina.fr";

const missing = ["APP_URL", "DATABASE_URL"].filter((name) => !env[name]).concat(secrets.missing);
if (authMode === "password") {
  if (!env.ADMIN_EMAIL?.trim()) missing.push("ADMIN_EMAIL (votre adresse de connexion)");
  // Le mot de passe (ADMIN_PASSWORD ou ADMIN_PASSWORD_HASH) peut être retiré des variables une fois posé : il reste
  // en base (empreinte). Sans mot de passe nulle part, scripts/ensure-admin.ts arrête le démarrage avec un message clair.
} else if (!preprod && !env.BREVO_API_KEY) missing.push("BREVO_API_KEY (ou PREPROD_PASSWORD pour la pré-production)");
if (missing.length) {
  console.error(`\n✗ Variables manquantes : ${missing.join(", ")}\n  Voir README › Mise en ligne › Railway.\n`);
  process.exit(1);
}
console.info(`Triaina CMS · ${env.APP_URL} · données dans ${dataDir}${preprod ? " · mode pré-production" : ""} · connexion : ${authMode === "password" ? "e-mail + mot de passe (verrouillé)" : "lien par e-mail"}`);

const tsx = (script) => execFileSync(process.execPath, ["--import", "tsx", script], { stdio: "inherit", env });
tsx("scripts/db-migrate.ts");
if (preprod) tsx("scripts/demo-init.ts");
tsx("scripts/db-seed.ts");
if (authMode === "password") tsx("scripts/ensure-admin.ts");

const children = [];
if (preprod) children.push(spawn(process.execPath, ["--import", "tsx", "scripts/demo-host.ts"], { stdio: "inherit", env }));
const next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", env.PORT ?? "3000"], { stdio: "inherit", env });
children.push(next);

const stop = () => children.forEach((child) => child.kill("SIGTERM"));
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
next.on("exit", (code) => {
  stop();
  process.exit(code ?? 0);
});
