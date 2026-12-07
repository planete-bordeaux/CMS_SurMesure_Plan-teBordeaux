import "server-only";
import { inArray } from "drizzle-orm";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import type { BetterAuthPlugin } from "better-auth";
import * as z from "zod";
import { db } from "@/lib/db/client";
import { user } from "@/lib/db/schema";
import { env } from "@/lib/env";

/**
 * Accès démo de la version locale : un clic sur un compte de démonstration ouvre
 * une session, sans e-mail ni lien. Jamais disponible sur un CMS en ligne :
 * - le CMS doit tourner sur http://localhost (APP_URL) et la requête arriver par localhost ;
 * - en build de production, il faut en plus ENABLE_DEMO_LOGIN=true (posé par `pnpm app`) ;
 * - seuls les comptes de démonstration ci-dessous sont acceptés ;
 * - le point d'entrée est « serveur seulement » : aucune URL /api/auth ne l'expose.
 */

type DemoAccountSpec = { email: string; description: string };

/** Comptes créés par `pnpm setup` (scripts/db-seed.ts). */
function demoAccountSpecs(): DemoAccountSpec[] {
  const owner = (process.env.SEED_OWNER_EMAIL ?? "agence@triaina.fr").trim().toLowerCase();
  return [
    { email: owner, description: "Agence · tous les sites, membres et réglages" },
    { email: "claire@hotel-demo.fr", description: "Éditrice de l'Hôtel Démo" },
    { email: "direction@hotel-demo.fr", description: "Lecture seule sur l'Hôtel Démo" },
    { email: "chef@bistrot-demo.fr", description: "Éditeur du Bistrot Démo" },
  ];
}

const LOCAL_URL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/**
 * Règle d'activation (séparée pour être testée) : CMS local (option explicite en build de production),
 * ou pré-production en ligne protégée par PREPROD_PASSWORD (option explicite également).
 */
export function demoLoginAllowed(appUrl: string, isProd: boolean, flag: string | undefined, preprodPassword?: string): boolean {
  if (LOCAL_URL.test(appUrl)) return !isProd || flag === "true";
  return Boolean(preprodPassword?.trim()) && flag === "true";
}

export function demoLoginEnabled(): boolean {
  if (env.authMode !== "link") return false;
  return demoLoginAllowed(env.appUrl, env.isProd, process.env.ENABLE_DEMO_LOGIN, process.env.PREPROD_PASSWORD);
}

/** Pré-production en ligne (tout le CMS derrière PREPROD_PASSWORD, voir middleware.ts). */
export function preprodActive(): boolean {
  return Boolean(process.env.PREPROD_PASSWORD?.trim());
}

/** La requête vient-elle de la machine elle-même (pas d'un autre appareil du réseau) ? */
export function isLocalHost(host: string | null | undefined): boolean {
  return Boolean(host && LOCAL_HOST.test(host));
}

export type DemoAccount = { email: string; name: string; description: string };

/** Comptes de démonstration présents dans la base (vide si l'accès démo est désactivé). */
export async function listDemoAccounts(): Promise<DemoAccount[]> {
  if (!demoLoginEnabled()) return [];
  const specs = demoAccountSpecs();
  const rows = await db
    .select({ email: user.email, name: user.name })
    .from(user)
    .where(inArray(user.email, specs.map((s) => s.email)));
  const names = new Map(rows.map((r) => [r.email.toLowerCase(), r.name]));
  return specs.filter((s) => names.has(s.email)).map((s) => ({ ...s, name: names.get(s.email) || s.email }));
}

/** Point d'entrée Better Auth : ouvre une session pour un compte de démonstration. */
export const demoLogin = () =>
  ({
    id: "demo-login",
    endpoints: {
      demoSignIn: createAuthEndpoint.serverOnly({ method: "POST", body: z.object({ email: z.email() }) }, async (ctx) => {
        if (!demoLoginEnabled()) throw new APIError("NOT_FOUND");
        const email = ctx.body.email.trim().toLowerCase();
        if (!demoAccountSpecs().some((s) => s.email === email)) throw new APIError("FORBIDDEN");
        const found = await ctx.context.internalAdapter.findUserByEmail(email);
        if (!found?.user) throw new APIError("NOT_FOUND");
        const session = await ctx.context.internalAdapter.createSession(found.user.id);
        if (!session) throw new APIError("INTERNAL_SERVER_ERROR");
        await setSessionCookie(ctx, { session, user: found.user });
        return ctx.json({ ok: true });
      }),
    },
  }) satisfies BetterAuthPlugin;
