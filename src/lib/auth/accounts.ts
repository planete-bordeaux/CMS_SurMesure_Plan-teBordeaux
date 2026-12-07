import { createHash, randomBytes } from "node:crypto";
import { and, count, eq, gt, like, ne } from "drizzle-orm";
import type { LibSQLDatabase } from "drizzle-orm/libsql";
import { hashPassword } from "better-auth/crypto";
import { account, organization, organizationMember, session, siteMember, user, verification, type schema } from "@/lib/db/schema";
import { passwordProblem } from "./password-policy";

/**
 * Comptes clients du CMS verrouillé (AUTH_MODE=password) : une personne invitée sur un site reçoit un lien
 * d'activation à usage unique, choisit son mot de passe, puis se connecte comme le propriétaire. Pas d'e-mail
 * nécessaire : le lien est remis par la personne qui invite. Sans « server-only » : utilisé aussi au démarrage et
 * par les tests.
 *
 * Règle d'accès : un compte client ne peut ouvrir une session que tant qu'il a accès à au moins un site
 * (`site_member`). Les comptes de l'agence (accès à tous les sites) restent fixés par les variables d'environnement.
 */

type Db = LibSQLDatabase<typeof schema>;

/** Préfixe des jetons d'invitation dans la table `verification` (seule leur empreinte est stockée). */
export const INVITE_PREFIX = "invite:";
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

const digest = (token: string) => `${INVITE_PREFIX}${createHash("sha256").update(token).digest("hex")}`;

export class InvitationError extends Error {}

/** Organisation de l'agence (créée au démarrage, voir admin.ts) : ses comptes restent fixés par l'environnement. */
export const AGENCY_ORG_SLUG = "triaina";

/**
 * Vrai si la personne a un accès client : au moins un site, ou administratrice d'un espace client (organisation autre
 * que celle de l'agence, rôle `admin`), même encore sans site, pour qu'elle puisse connecter le premier. Les
 * propriétaires et l'agence ne sont jamais ouverts par cette règle : ils passent par la liste de l'environnement.
 */
export async function hasSiteAccess(db: Db, userId: string): Promise<boolean> {
  const [row] = await db.select({ n: count() }).from(siteMember).where(eq(siteMember.userId, userId));
  if ((row?.n ?? 0) > 0) return true;
  const [space] = await db
    .select({ n: count() })
    .from(organizationMember)
    .innerJoin(organization, eq(organization.id, organizationMember.organizationId))
    .where(and(eq(organizationMember.userId, userId), eq(organizationMember.role, "admin"), ne(organization.slug, AGENCY_ORG_SLUG)));
  return (space?.n ?? 0) > 0;
}

/** Compte client actif pour cette adresse (accès à au moins un site), sinon null. */
export async function memberAccountId(db: Db, email: string): Promise<string | null> {
  const [found] = await db.select({ id: user.id }).from(user).where(eq(user.email, email.trim().toLowerCase())).limit(1);
  return found && (await hasSiteAccess(db, found.id)) ? found.id : null;
}

/**
 * Règle unique d'ouverture de session (connexion ET chaque requête, voir auth.ts et server/session.ts) : adresse de la
 * liste de l'agence (liste vide = aucune restriction, mode « link »), ou compte client qui a accès à au moins un site.
 */
export async function mayOpenSession(db: Db, allowedEmails: string[], email: string): Promise<boolean> {
  const address = email.trim().toLowerCase();
  if (allowedEmails.length === 0 || allowedEmails.includes(address)) return true;
  return (await memberAccountId(db, address)) !== null;
}

/** Vrai si un mot de passe est déjà défini (le compte est activé). */
export async function hasPassword(db: Db, userId: string): Promise<boolean> {
  const [credential] = await db
    .select({ password: account.password })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, "credential")))
    .limit(1);
  return Boolean(credential?.password);
}

/** Nouveau lien d'invitation (remplace les précédents de la même personne). Renvoie le jeton en clair, une seule fois. */
export async function createInvitation(db: Db, userId: string, now = Date.now()): Promise<string> {
  await revokeInvitations(db, userId);
  const token = randomBytes(32).toString("base64url");
  await db.insert(verification).values({ id: crypto.randomUUID(), identifier: digest(token), value: userId, expiresAt: new Date(now + INVITE_TTL_MS) });
  return token;
}

export async function revokeInvitations(db: Db, userId: string) {
  await db.delete(verification).where(and(like(verification.identifier, `${INVITE_PREFIX}%`), eq(verification.value, userId)));
}

/**
 * Mot de passe choisi par la personne qui invite (au lieu du lien d'activation) : le compte est activé tout de suite.
 * Réservé aux comptes sans mot de passe ; les liens d'activation en attente sont annulés.
 */
export async function setInitialPassword(db: Db, userId: string, password: string, now = Date.now()) {
  const hash = await hashPassword(password);
  const [credential] = await db
    .select({ id: account.id, password: account.password })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, "credential")))
    .limit(1);
  if (credential?.password) throw new InvitationError("Cette personne a déjà un mot de passe.");
  if (credential) await db.update(account).set({ password: hash, updatedAt: new Date(now) }).where(eq(account.id, credential.id));
  else await db.insert(account).values({ id: crypto.randomUUID(), accountId: userId, providerId: "credential", userId, password: hash });
  await db.update(user).set({ emailVerified: true }).where(eq(user.id, userId));
  await revokeInvitations(db, userId);
}

/** Personne visée par un lien encore valable (non expiré, compte toujours invité sur un site), sinon null. */
export async function readInvitation(db: Db, token: string, now = Date.now()) {
  if (!TOKEN_SHAPE.test(token)) return null;
  const [row] = await db
    .select({ userId: verification.value })
    .from(verification)
    .where(and(eq(verification.identifier, digest(token)), gt(verification.expiresAt, new Date(now))))
    .limit(1);
  if (!row) return null;
  const [person] = await db.select({ id: user.id, email: user.email, name: user.name }).from(user).where(eq(user.id, row.userId)).limit(1);
  if (!person || !(await hasSiteAccess(db, person.id))) return null;
  return person;
}

/**
 * Active le compte : pose le mot de passe choisi (empreinte), confirme l'adresse, consomme le lien et ferme les
 * sessions ouvertes avant (un lien sert aussi à remplacer un mot de passe oublié).
 */
export async function acceptInvitation(db: Db, token: string, input: { name?: string; password: string }, now = Date.now()) {
  const person = await readInvitation(db, token, now);
  if (!person) throw new InvitationError("Ce lien a expiré ou a déjà été utilisé. Demandez-en un nouveau à la personne qui vous a invité.");
  const name = input.name?.trim().slice(0, 80) || person.name;
  const problem = passwordProblem(input.password, { email: person.email, name });
  if (problem) throw new InvitationError(problem);

  const hash = await hashPassword(input.password);
  const [credential] = await db
    .select({ id: account.id })
    .from(account)
    .where(and(eq(account.userId, person.id), eq(account.providerId, "credential")))
    .limit(1);
  if (credential) await db.update(account).set({ password: hash, updatedAt: new Date(now) }).where(eq(account.id, credential.id));
  else await db.insert(account).values({ id: crypto.randomUUID(), accountId: person.id, providerId: "credential", userId: person.id, password: hash });
  await db.update(user).set({ name, emailVerified: true }).where(eq(user.id, person.id));
  await revokeInvitations(db, person.id);
  await db.delete(session).where(eq(session.userId, person.id));
  return { userId: person.id, email: person.email };
}
