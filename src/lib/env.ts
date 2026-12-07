import "server-only";

/**
 * Variables d'environnement (serveur uniquement). Voir .env.example.
 * En production, les secrets manquants font échouer le démarrage.
 */

const isProd = process.env.NODE_ENV === "production";

function read(name: string, fallback?: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : fallback;
}

function required(name: string, devFallback: string): string {
  const value = read(name);
  if (value) return value;
  if (isProd && process.env.NEXT_PHASE !== "phase-production-build") {
    throw new Error(`Variable d'environnement manquante : ${name}`);
  }
  return devFallback;
}

/**
 * Mode de connexion :
 * - « password » : e-mail + mot de passe, aucun lien par e-mail, aucun accès démo ; seules les adresses de
 *   AUTH_ALLOWED_EMAILS (par défaut ADMIN_EMAIL) peuvent ouvrir une session. Défaut en production.
 * - « link » : lien magique par e-mail (agence + clients invités), accès démo local. Défaut en développement.
 */
const authMode: "password" | "link" = read("AUTH_MODE") === "link" ? "link" : read("AUTH_MODE") === "password" ? "password" : isProd ? "password" : "link";

const adminEmail = read("ADMIN_EMAIL")?.toLowerCase();
const allowedEmails = (read("AUTH_ALLOWED_EMAILS") ?? adminEmail ?? "")
  .split(/[,\s;]+/)
  .map((value) => value.trim().toLowerCase())
  .filter(Boolean);

export const env = {
  authMode,
  adminEmail,
  /** Adresses autorisées à ouvrir une session (vide : pas de restriction, mode « link » seulement). */
  allowedEmails,
  isProd,
  isTest: process.env.NODE_ENV === "test" || process.env.TRIAINA_TEST === "1",
  appUrl: read("APP_URL", "http://localhost:3000")!.replace(/\/+$/, ""),
  authSecret: required("BETTER_AUTH_SECRET", "dev-secret-triaina-cms-a-remplacer-en-production-0123456789"),
  /**
   * Clé DÉDIÉE au chiffrement des secrets en base (identifiants de la GitHub App), distincte du secret des sessions.
   * null en production si elle manque : mode dégradé (lecture des anciens secrets, aucun nouvel enregistrement),
   * plutôt qu'un CMS hors ligne (voir scripts/lib/secrets.mjs).
   */
  secretBoxKey: read("SECRET_BOX_KEY") ?? (isProd ? null : "dev-secret-box-triaina-cms-a-remplacer-en-production-9876543210"),
  /**
   * Rotation de SECRET_BOX_KEY : l'ancienne clé, le temps d'un démarrage. Les secrets en base sont lus avec elle puis
   * re-scellés avec la nouvelle ; retirez ensuite cette variable.
   */
  secretBoxPreviousKey: read("SECRET_BOX_KEY_PREVIOUS") ?? null,
  brevoApiKey: read("BREVO_API_KEY"),
  mailFrom: read("MAIL_FROM", "CMS Planète Bordeaux <cms@triaina.fr>")!,
  github: {
    appId: read("GITHUB_APP_ID"),
    appSlug: read("GITHUB_APP_SLUG"),
    /** Clé privée (PKCS#1 ou PKCS#8) ; les « \n » échappés sont acceptés. */
    privateKey: read("GITHUB_APP_PRIVATE_KEY")?.replace(/\\n/g, "\n"),
  },
  /**
   * Assistant Claude du CMS (fenêtre « Claude » des pages d'un site). Sans ANTHROPIC_API_KEY, la fenêtre n'apparaît pas.
   * Plafonds de dépense estimée par jour (UTC), en dollars : par personne et pour tout le CMS.
   */
  assistant: {
    apiKey: read("ANTHROPIC_API_KEY"),
    model: read("ASSISTANT_MODEL", "claude-sonnet-5-5")!,
    effort: (["low", "medium", "high", "xhigh", "max"] as const).find((level) => level === read("ASSISTANT_EFFORT")) ?? "high",
    dailyBudgetUsd: Number(read("ASSISTANT_DAILY_BUDGET_USD", "5")),
    dailyBudgetTotalUsd: Number(read("ASSISTANT_DAILY_BUDGET_TOTAL_USD", "25")),
  },
  /** Boîte aux lettres de développement (liens magiques lisibles sans e-mail). */
  devMailbox: authMode === "link" && (!isProd || read("ENABLE_DEV_MAILBOX") === "true"),
};
