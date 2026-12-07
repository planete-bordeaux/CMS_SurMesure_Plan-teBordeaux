import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, isAPIError } from "better-auth/api";
import { magicLink } from "better-auth/plugins";
import { nextCookies } from "better-auth/next-js";
import { and, count, eq, gte } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { auditLog, schema, user } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { sendMail } from "./mailer";
import { invitationEmail, signInEmail } from "./emails";
import { demoLogin } from "./demo";
import { mayOpenSession } from "./accounts";

/** Adresse du client, dans le même ordre de confiance que la limitation de débit (voir advanced.ipAddress). */
function clientIp(headers?: Headers): string | null {
  if (!headers) return null;
  return headers.get("x-real-ip") ?? headers.get("cf-connecting-ip") ?? headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
}

const PASSWORD_MODE = env.authMode === "password";

/**
 * Mode « password » : ouvrent une session les adresses de la liste autorisée (agence, variables d'environnement) et
 * les comptes clients qui ont accès à au moins un site (invités depuis la page Membres).
 */
const isAllowed = (email: string) => mayOpenSession(db, env.allowedEmails, email);

/**
 * Protection de la connexion (15 minutes glissantes) :
 * - PAR IP : MAX_FAILURES (5) échecs sur un même e-mail depuis une même adresse IP, puis refus (429) pour cette IP ;
 * - GLOBAL : au-delà de BACKOFF_FROM échecs sur un même e-mail toutes IP confondues (attaque répartie), PAS de blocage
 *   total (sinon n'importe qui verrouillerait le propriétaire) mais un ralentissement progressif : les tentatives sont
 *   traitées une par une, avec un délai qui double tous les 5 échecs (plafonné), et la file d'attente est bornée ;
 * - les appareils déjà connectés avec succès (cookie signé « appareil connu », lié à l'e-mail) ne sont pas ralentis :
 *   le propriétaire se connecte normalement pendant une attaque.
 */
const MAX_FAILURES = Number(process.env.AUTH_MAX_FAILURES ?? 5);
const BACKOFF_FROM = Number(process.env.AUTH_BACKOFF_FROM ?? 10);
const BACKOFF_BASE_MS = Number(process.env.AUTH_BACKOFF_BASE_MS ?? 1000);
const BACKOFF_MAX_MS = 15_000;
const SLOW_LANE_MAX_WAITING = 50;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const DEVICE_COOKIE = "triaina.device";

async function failureCounts(email: string, ip: string | null) {
  const since = new Date(Date.now() - FAILURE_WINDOW_MS);
  const base = and(eq(auditLog.action, "auth.failed"), eq(auditLog.target, email), gte(auditLog.createdAt, since));
  const [total] = await db.select({ n: count() }).from(auditLog).where(base);
  const [fromIp] = ip ? await db.select({ n: count() }).from(auditLog).where(and(base, eq(auditLog.ip, ip))) : [{ n: 0 }];
  return { total: total?.n ?? 0, fromIp: fromIp?.n ?? 0 };
}

/** Délai imposé à une tentative sans appareil connu, selon le nombre d'échecs récents toutes IP confondues. */
export function backoffDelay(totalFailures: number, base = BACKOFF_BASE_MS, from = BACKOFF_FROM): number {
  if (totalFailures < from) return 0;
  return Math.min(base * 2 ** Math.floor((totalFailures - from) / 5), BACKOFF_MAX_MS);
}

// File des tentatives ralenties : traitées une par une, pour qu'une attaque répartie ne contourne pas le délai en parallèle.
let slowLane: Promise<void> = Promise.resolve();
let slowLaneWaiting = 0;
const lastAttackLog = new Map<string, number>();

async function throughSlowLane(delay: number) {
  if (slowLaneWaiting >= SLOW_LANE_MAX_WAITING) return false;
  slowLaneWaiting++;
  const turn = slowLane.then(() => new Promise<void>((resolve) => setTimeout(resolve, delay)));
  slowLane = turn.catch(() => undefined);
  try {
    await turn;
    return true;
  } finally {
    slowLaneWaiting--;
  }
}

/** Pic d'échecs : une ligne au journal (et dans les journaux du serveur) par adresse et par fenêtre. */
async function logAttack(email: string, failures: number) {
  const last = lastAttackLog.get(email) ?? 0;
  if (Date.now() - last < FAILURE_WINDOW_MS) return;
  lastAttackLog.set(email, Date.now());
  console.warn(`[auth] pic d'échecs de connexion sur ${email} : ${failures} en 15 min — tentatives ralenties`);
  await db.insert(auditLog).values({ action: "auth.attack", target: email, actorLabel: email, meta: { failures } });
}

/** Adresse e-mail d'une requête de connexion : texte, 254 caractères au plus (rien d'autre n'est écrit au journal). */
function emailOf(body: unknown): string {
  const raw = (body as { email?: unknown } | undefined)?.email;
  return typeof raw === "string" ? raw.trim().toLowerCase().slice(0, 254) : "";
}

// Cookies « Secure » en production, sauf pour un build de production lancé en local sur http://localhost
// (`pnpm app`) : Safari y refuse les cookies Secure et la connexion échouerait.
const LOCAL_HTTP = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(env.appUrl);
const SECURE_COOKIES = env.isProd && !LOCAL_HTTP;

/** Liens envoyés au maximum par adresse et par heure (en plus de la limite par IP). Plus souple en local. */
const MAX_LINKS_PER_HOUR = Number(process.env.AUTH_LINKS_PER_HOUR ?? (env.isProd ? 5 : 100));

async function tooManyLinks(email: string) {
  const since = new Date(Date.now() - 3600 * 1000);
  const [row] = await db
    .select({ n: count() })
    .from(auditLog)
    .where(and(eq(auditLog.action, "auth.link_sent"), eq(auditLog.target, email), gte(auditLog.createdAt, since)));
  return (row?.n ?? 0) >= MAX_LINKS_PER_HOUR;
}

export const auth = betterAuth({
  appName: "CMS Planète Bordeaux",
  baseURL: env.appUrl,
  secret: env.authSecret,
  trustedOrigins: [env.appUrl],
  database: drizzleAdapter(db, {
    provider: "sqlite",
    schema: { ...schema, rateLimit: schema.rateLimit },
  }),
  emailAndPassword: {
    enabled: PASSWORD_MODE,
    // Aucun compte ne se crée depuis l'extérieur : le compte d'administration est posé au démarrage (scripts/ensure-admin.ts),
    // les comptes clients par invitation depuis la page Membres (lien d'activation, voir accounts.ts).
    disableSignUp: true,
    minPasswordLength: 14,
    maxPasswordLength: 128,
    autoSignIn: false,
    requireEmailVerification: false,
  },
  session: PASSWORD_MODE
    ? {
        // CMS verrouillé : session courte, prolongée à l'usage, et sans cache de cookie (une session révoquée s'arrête tout de suite).
        expiresIn: 60 * 60 * 12,
        updateAge: 60 * 30,
        cookieCache: { enabled: false },
      }
    : {
        expiresIn: 60 * 60 * 24 * 30, // 30 jours
        updateAge: 60 * 60 * 24, // prolongée au plus une fois par jour
        cookieCache: { enabled: true, maxAge: 60 * 5 },
      },
  rateLimit: {
    enabled: !env.isTest,
    storage: "database",
    window: 60,
    max: 120,
    customRules: {
      "/sign-in/email": { window: 60, max: Number(process.env.AUTH_PASSWORD_PER_MINUTE ?? (env.isProd ? 5 : 60)) },
      "/sign-in/magic-link": { window: 60, max: Number(process.env.AUTH_LINKS_PER_MINUTE ?? (env.isProd ? 5 : 60)) },
      // Réglable pour les parcours de bout en bout seulement (plus de 20 connexions par minute) ; 20 par défaut.
      "/magic-link/verify": { window: 60, max: Number(process.env.AUTH_VERIFY_PER_MINUTE ?? 20) },
    },
  },
  advanced: {
    cookiePrefix: "triaina",
    useSecureCookies: SECURE_COOKIES,
    defaultCookieAttributes: { httpOnly: true, sameSite: "lax", secure: SECURE_COOKIES },
    ipAddress: { ipAddressHeaders: ["x-real-ip", "cf-connecting-ip", "x-forwarded-for"] },
  },
  hooks: {
    // Connexion par mot de passe : adresse non autorisée = même réponse qu'un mauvais mot de passe ; blocage après trop d'échecs.
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/sign-in/email") return;
      const email = emailOf(ctx.body);
      if (!email) return;
      const ip = clientIp(ctx.request?.headers);
      const knownDevice = (await ctx.getSignedCookie(DEVICE_COOKIE, env.authSecret)) === email;
      const failures = await failureCounts(email, ip);
      if (failures.fromIp >= MAX_FAILURES) {
        throw new APIError("TOO_MANY_REQUESTS", { message: "Trop de tentatives. Réessayez dans quelques minutes." });
      }
      const delay = knownDevice ? 0 : backoffDelay(failures.total);
      if (delay > 0) {
        await logAttack(email, failures.total);
        if (!(await throughSlowLane(delay))) throw new APIError("TOO_MANY_REQUESTS", { message: "Trop de tentatives. Réessayez dans quelques minutes." });
      }
      if (!(await isAllowed(email))) {
        await db.insert(auditLog).values({ action: "auth.failed", target: email, actorLabel: email, ip, meta: { reason: "not_allowed" } });
        // Même corps de réponse qu'un mauvais mot de passe (rien ne permet de deviner l'adresse autorisée).
        throw new APIError("UNAUTHORIZED", { message: "Invalid email or password", code: "INVALID_EMAIL_OR_PASSWORD" });
      }
    }),
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/sign-in/email") return;
      const email = emailOf(ctx.body);
      if (!email) return;
      if (isAPIError(ctx.context.returned)) {
        await db.insert(auditLog).values({ action: "auth.failed", target: email, actorLabel: email, ip: clientIp(ctx.request?.headers) });
        return;
      }
      // Connexion réussie : cet appareil devient « connu » pour cet e-mail (pas de ralentissement pendant une attaque).
      await ctx.setSignedCookie(DEVICE_COOKIE, email, env.authSecret, {
        httpOnly: true,
        secure: SECURE_COOKIES,
        sameSite: "lax",
        path: "/api/auth",
        maxAge: 60 * 60 * 24 * 180,
      });
    }),
  },
  plugins: PASSWORD_MODE
    ? [nextCookies()]
    : [
        magicLink({
          expiresIn: 60 * 15,
          disableSignUp: true,
          storeToken: "hashed",
          async sendMagicLink({ email, url, metadata }) {
            const address = email.toLowerCase();
            // Adresse inconnue : on n'envoie rien, mais la réponse reste identique
            // (impossible de deviner qui a un compte).
            const [account] = await db.select({ id: user.id }).from(user).where(eq(user.email, address)).limit(1);
            if (!account) return;
            if (await tooManyLinks(address)) return;

            const mail =
              metadata?.kind === "invitation"
                ? invitationEmail(address, url, { inviter: String(metadata.inviter ?? "Triaina"), siteName: String(metadata.siteName ?? "") })
                : signInEmail(address, url);
            await sendMail(mail);
            await db.insert(auditLog).values({ action: "auth.link_sent", target: address, actorId: account.id, actorLabel: address });
          },
        }),
        // Version locale uniquement (voir demo.ts) ; nextCookies doit rester en dernier.
        demoLogin(),
        nextCookies(),
      ],
  databaseHooks: {
    session: {
      create: {
        // Dernier verrou : une adresse non autorisée n'ouvre jamais de session, quel que soit le chemin pris.
        async before(session) {
          if (env.allowedEmails.length === 0) return;
          const [row] = await db.select({ email: user.email }).from(user).where(eq(user.id, session.userId)).limit(1);
          if (!row || !(await isAllowed(row.email))) return false;
        },
        async after(session) {
          await db.insert(auditLog).values({
            action: "auth.sign_in",
            actorId: session.userId,
            ip: session.ipAddress ?? null,
            meta: { userAgent: session.userAgent ?? null },
          });
        },
      },
    },
  },
});

export type AuthSession = typeof auth.$Infer.Session;
