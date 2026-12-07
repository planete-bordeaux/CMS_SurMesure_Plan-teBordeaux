import { and, eq, notInArray, notLike } from "drizzle-orm";
import type { LibSQLDatabase } from "drizzle-orm/libsql";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { account, organization, organizationMember, session, user, verification, type schema } from "@/lib/db/schema";
import { hasSiteAccess, INVITE_PREFIX } from "./accounts";

/**
 * Compte d'administration unique (verrouillage du CMS). Utilisé au démarrage (scripts/ensure-admin.ts),
 * par le script interactif (scripts/admin-password.ts) et par les tests. Sans « server-only » : il tourne aussi
 * hors de Next.
 */

type Db = LibSQLDatabase<typeof schema>;

export type AdminInput = {
  email: string;
  name: string;
  /** Mot de passe en clair (haché ici) ou, mieux, empreinte déjà calculée (variable ADMIN_PASSWORD_HASH). */
  password?: string;
  passwordHash?: string;
};

/** Crée ou met à jour le compte d'administration : utilisateur, mot de passe (empreinte scrypt), propriétaire de l'agence. */
export async function ensureAdmin(db: Db, input: AdminInput): Promise<{ userId: string; created: boolean; passwordSet: boolean }> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim() || email;
  let [found] = await db.select().from(user).where(eq(user.email, email)).limit(1);
  let created = false;
  if (!found) {
    const id = crypto.randomUUID();
    await db.insert(user).values({ id, email, name, emailVerified: true });
    [found] = await db.select().from(user).where(eq(user.id, id)).limit(1);
    created = true;
  } else if (found.name !== name || !found.emailVerified) {
    await db.update(user).set({ name, emailVerified: true }).where(eq(user.id, found.id));
  }
  const userId = found!.id;

  let passwordSet = false;
  const [credential] = await db.select().from(account).where(and(eq(account.userId, userId), eq(account.providerId, "credential"))).limit(1);
  // Mot de passe inchangé (même empreinte, ou même mot de passe en clair) : on ne touche à rien, pour ne pas
  // fermer la session de la personne connectée à chaque redéploiement.
  let unchanged = false;
  if (credential?.password) {
    if (input.passwordHash?.trim()) unchanged = credential.password === input.passwordHash.trim();
    else if (input.password) unchanged = await verifyPassword({ hash: credential.password, password: input.password }).catch(() => false);
  }
  const hash = unchanged ? null : input.passwordHash?.trim() || (input.password ? await hashPassword(input.password) : null);
  if (hash) {
    if (credential) await db.update(account).set({ password: hash, updatedAt: new Date() }).where(eq(account.id, credential.id));
    else await db.insert(account).values({ id: crypto.randomUUID(), accountId: userId, providerId: "credential", userId, password: hash });
    // Nouveau mot de passe : toute session ouverte avant est fermée.
    await db.delete(session).where(eq(session.userId, userId));
    passwordSet = true;
  } else if (!credential?.password) {
    throw new Error("Aucun mot de passe n'est défini pour le compte d'administration.");
  }

  // Propriétaire de l'agence « triaina » (créée si besoin).
  let [org] = await db.select().from(organization).where(eq(organization.slug, "triaina")).limit(1);
  if (!org) [org] = await db.insert(organization).values({ name: "Triaina", slug: "triaina" }).returning();
  const [membership] = await db
    .select()
    .from(organizationMember)
    .where(and(eq(organizationMember.organizationId, org!.id), eq(organizationMember.userId, userId)))
    .limit(1);
  if (!membership) await db.insert(organizationMember).values({ organizationId: org!.id, userId, role: "owner" });
  else if (membership.role !== "owner") await db.update(organizationMember).set({ role: "owner" }).where(eq(organizationMember.id, membership.id));

  return { userId, created, passwordSet };
}

/**
 * Verrouillage : ferme les sessions de toute adresse qui n'est ni autorisée (variables d'environnement) ni un compte
 * client actif (accès à au moins un site), et supprime les jetons de connexion par lien en attente — les liens
 * d'invitation des comptes clients sont conservés. Rien n'est supprimé d'autre (comptes, droits, journal).
 */
export async function lockDown(db: Db, allowedEmails: string[]): Promise<{ sessionsClosed: number; tokensRemoved: number }> {
  const others = await db.select({ id: user.id }).from(user).where(notInArray(user.email, allowedEmails.length ? allowedEmails : ["__aucun__"]));
  let sessionsClosed = 0;
  for (const row of others) {
    if (await hasSiteAccess(db, row.id)) continue;
    const closed = await db.delete(session).where(eq(session.userId, row.id)).returning({ id: session.id });
    sessionsClosed += closed.length;
  }
  const tokens = await db.delete(verification).where(notLike(verification.identifier, `${INVITE_PREFIX}%`)).returning({ id: verification.id });
  return { sessionsClosed, tokensRemoved: tokens.length };
}
