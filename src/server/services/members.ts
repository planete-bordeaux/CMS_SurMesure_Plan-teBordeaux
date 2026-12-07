import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { z } from "zod";
import { db } from "@/lib/db/client";
import { organizationMember, session, site, siteMember, user } from "@/lib/db/schema";
import { createInvitation, hasPassword, hasSiteAccess, revokeInvitations, setInitialPassword } from "@/lib/auth/accounts";
import { passwordProblem } from "@/lib/auth/password-policy";
import { assignableRoles, can, type Role } from "@/lib/security/permissions";
import { auth } from "@/lib/auth/auth";
import { env } from "@/lib/env";
import { requireSiteAccess, type Actor } from "../access";
import { recordAudit, siteAudit } from "../audit";
import { openSite } from "../site-store";
import { matchPath } from "@/lib/config/paths";
import { humanize } from "@/lib/config/parse";
import { AppError, forbidden, notFound } from "../errors";

/**
 * Membres d'un site : personnes de l'agence (rôle hérité) et clients (rôle par site).
 */

/** En-têtes de la requête (vides hors requête HTTP, ex. tests ou scripts). */
async function requestHeaders(): Promise<Headers> {
  try {
    return new Headers(await headers());
  } catch {
    return new Headers();
  }
}

export type MemberRow = {
  userId: string;
  name: string;
  email: string;
  role: Role;
  viaAgency: boolean;
  pending: boolean;
  since: Date;
  isYou: boolean;
};

export async function listMembers(actor: Actor, siteSlug: string) {
  const access = await requireSiteAccess(actor, siteSlug, "members:read");
  const agency = await db
    .select({ userId: user.id, name: user.name, email: user.email, role: organizationMember.role, verified: user.emailVerified, since: organizationMember.createdAt })
    .from(organizationMember)
    .innerJoin(user, eq(user.id, organizationMember.userId))
    .where(eq(organizationMember.organizationId, access.site.organizationId))
    .orderBy(asc(user.name));
  const clients = await db
    .select({ userId: user.id, name: user.name, email: user.email, role: siteMember.role, verified: user.emailVerified, since: siteMember.createdAt })
    .from(siteMember)
    .innerJoin(user, eq(user.id, siteMember.userId))
    .where(eq(siteMember.siteId, access.site.id))
    .orderBy(asc(user.name));

  const agencyIds = new Set(agency.map((a) => a.userId));
  const rows: MemberRow[] = [
    ...clients
      .filter((c) => !agencyIds.has(c.userId))
      .map((c) => ({ ...c, viaAgency: false, pending: !c.verified, isYou: c.userId === actor.id })),
    ...agency.map((a) => ({ ...a, viaAgency: true, pending: !a.verified, isYou: a.userId === actor.id })),
  ];
  return {
    members: rows,
    canManage: can(access.role, "members:manage"),
    myRole: access.role,
    assignable: assignableRoles(access.role).filter((r): r is "editor" | "viewer" => r === "editor" || r === "viewer"),
    audit: await readableAudit(access),
  };
}

/** Journal du site, avec des cibles lisibles (« Pages › Accueil (FR) » plutôt qu'un chemin de fichier). */
async function readableAudit(access: Awaited<ReturnType<typeof requireSiteAccess>>) {
  const entries = await siteAudit(access.site.id, { limit: 40 });
  let config: Awaited<ReturnType<typeof openSite>>["config"] | null = null;
  try {
    config = (await openSite(access)).config;
  } catch {}
  if (!config) return entries;
  return entries.map((entry) => {
    if (!entry.target || (!entry.action.startsWith("content.") && entry.action !== "conflict.resolve")) return entry;
    const match = matchPath(config!, entry.target);
    if (match?.kind !== "entry") return entry;
    const label = match.entry.type === "file" ? match.entry.label : `${match.entry.label} › ${humanize(match.slug ?? "")}`;
    return { ...entry, target: `${label}${match.locale ? ` (${match.locale.toUpperCase()})` : ""}` };
  });
}

const inviteInput = z.object({
  email: z.email("Adresse e-mail invalide.").transform((v) => v.trim().toLowerCase()),
  name: z.string().trim().max(80).optional(),
  role: z.enum(["editor", "viewer"], { error: "Rôle invalide." }),
  /** CMS verrouillé : mot de passe choisi par la personne qui invite (sinon, lien d'activation). */
  password: z.string().max(256).optional(),
});

/** Adresse du lien d'activation remise à la personne invitée (CMS verrouillé). */
const invitationUrl = (token: string) => `${env.appUrl}/invitation/${token}`;

/**
 * Invite une personne sur un site. CMS verrouillé (AUTH_MODE=password) : renvoie un lien d'activation à usage unique
 * (7 jours) à lui transmettre, où elle choisit son mot de passe ; aucun lien si elle a déjà un compte activé (le site
 * s'ajoute à sa liste). Mode « link » : e-mail avec un lien de connexion.
 */
export async function inviteMember(
  actor: Actor,
  siteSlug: string,
  raw: unknown,
  ip?: string | null,
): Promise<{ userId: string; inviteUrl: string | null; passwordSet: boolean }> {
  const access = await requireSiteAccess(actor, siteSlug, "members:manage");
  const input = inviteInput.parse(raw);
  const password = env.authMode === "password" && input.password ? input.password : null;

  const [existing] = await db.select().from(user).where(eq(user.email, input.email)).limit(1);
  // Mot de passe choisi à l'invitation : vérifié AVANT toute écriture (règles du compte d'agence, compte sans mot de passe).
  if (password) {
    const problem = passwordProblem(password, { email: input.email, name: input.name });
    if (problem) throw new AppError(problem);
    if (existing && (await hasPassword(db, existing.id))) throw new AppError("Cette personne a déjà un compte avec son propre mot de passe : invitez-la sans en choisir un.");
  }
  let userId = existing?.id;
  if (!userId) {
    userId = crypto.randomUUID();
    await db.insert(user).values({
      id: userId,
      email: input.email,
      name: input.name || input.email.split("@")[0]!,
      emailVerified: false,
    });
  }

  const [orgMembership] = await db
    .select()
    .from(organizationMember)
    .where(and(eq(organizationMember.organizationId, access.site.organizationId), eq(organizationMember.userId, userId)))
    .limit(1);
  if (orgMembership) throw new AppError("Cette personne fait déjà partie de l'agence : elle a accès à tous les sites.");

  const [already] = await db
    .select()
    .from(siteMember)
    .where(and(eq(siteMember.siteId, access.site.id), eq(siteMember.userId, userId)))
    .limit(1);
  if (already) throw new AppError("Cette personne a déjà accès à ce site.");

  await db.insert(siteMember).values({ siteId: access.site.id, userId, role: input.role, invitedById: actor.id });

  if (env.authMode === "password") {
    if (password) await setInitialPassword(db, userId, password);
    const inviteUrl = password || (await hasPassword(db, userId)) ? null : invitationUrl(await createInvitation(db, userId));
    await recordAudit({
      actor,
      organizationId: access.site.organizationId,
      siteId: access.site.id,
      action: "member.invite",
      target: input.email,
      meta: { role: input.role, link: inviteUrl !== null, passwordSetByInviter: Boolean(password) },
      ip,
    });
    return { userId, inviteUrl, passwordSet: Boolean(password) };
  }

  // E-mail d'invitation avec un lien magique qui ouvre directement le site.
  await auth.api
    .signInMagicLink({
      body: {
        email: input.email,
        callbackURL: `/sites/${access.site.slug}`,
        errorCallbackURL: "/connexion?erreur=lien",
        metadata: { kind: "invitation", inviter: actor.name || actor.email, siteName: access.site.name },
      },
      headers: await requestHeaders(),
    })
    .catch((error) => console.error("Envoi de l'invitation impossible", error));

  await recordAudit({
    actor,
    organizationId: access.site.organizationId,
    siteId: access.site.id,
    action: "member.invite",
    target: input.email,
    meta: { role: input.role },
    ip,
  });
  return { userId, inviteUrl: null, passwordSet: false };
}

/**
 * Nouveau lien d'activation pour un membre du site (invitation expirée, mot de passe oublié). Refusé si la personne a
 * aussi accès à un site d'une autre organisation : personne ne peut reprendre la main sur un compte qu'il ne gère pas
 * entièrement.
 */
export async function memberLink(actor: Actor, siteSlug: string, raw: unknown, ip?: string | null): Promise<{ inviteUrl: string }> {
  const access = await requireSiteAccess(actor, siteSlug, "members:manage");
  if (env.authMode !== "password") throw new AppError("Les liens d'activation n'existent qu'avec la connexion par mot de passe.");
  const input = z.object({ userId: z.string().min(1) }).parse(raw);
  if (input.userId === actor.id) throw forbidden("Changez votre propre mot de passe depuis les réglages de l'hébergeur.");
  const sites = await db
    .select({ siteId: siteMember.siteId, organizationId: site.organizationId })
    .from(siteMember)
    .innerJoin(site, eq(site.id, siteMember.siteId))
    .where(eq(siteMember.userId, input.userId));
  if (!sites.some((row) => row.siteId === access.site.id)) throw notFound("Ce membre");
  if (sites.some((row) => row.organizationId !== access.site.organizationId)) {
    throw forbidden("Cette personne a aussi accès aux sites d'une autre organisation : elle seule peut changer son mot de passe.");
  }
  const [person] = await db.select({ email: user.email }).from(user).where(eq(user.id, input.userId)).limit(1);
  const inviteUrl = invitationUrl(await createInvitation(db, input.userId));
  await recordAudit({
    actor,
    organizationId: access.site.organizationId,
    siteId: access.site.id,
    action: "member.link",
    target: person?.email ?? input.userId,
    ip,
  });
  return { inviteUrl };
}

export async function changeMemberRole(actor: Actor, siteSlug: string, raw: unknown, ip?: string | null) {
  const access = await requireSiteAccess(actor, siteSlug, "members:manage");
  const input = z.object({ userId: z.string().min(1), role: z.enum(["editor", "viewer"]) }).parse(raw);
  if (input.userId === actor.id) throw forbidden("Vous ne pouvez pas modifier votre propre rôle.");
  const result = await db
    .update(siteMember)
    .set({ role: input.role })
    .where(and(eq(siteMember.siteId, access.site.id), eq(siteMember.userId, input.userId)))
    .returning({ id: siteMember.id });
  if (!result.length) throw notFound("Ce membre");
  await recordAudit({
    actor,
    organizationId: access.site.organizationId,
    siteId: access.site.id,
    action: "member.role",
    target: input.userId,
    meta: { role: input.role },
    ip,
  });
}

export async function removeMember(actor: Actor, siteSlug: string, raw: unknown, ip?: string | null) {
  const access = await requireSiteAccess(actor, siteSlug, "members:manage");
  const input = z.object({ userId: z.string().min(1) }).parse(raw);
  if (input.userId === actor.id) throw forbidden("Vous ne pouvez pas vous retirer vous-même.");
  const removed = await db
    .delete(siteMember)
    .where(and(eq(siteMember.siteId, access.site.id), eq(siteMember.userId, input.userId)))
    .returning({ userId: siteMember.userId });
  if (!removed.length) throw notFound("Ce membre");
  // Plus aucun site : ses sessions et ses liens d'activation tombent tout de suite (compte de l'agence excepté).
  if (!(await hasSiteAccess(db, input.userId))) {
    const [agency] = await db.select({ id: organizationMember.id }).from(organizationMember).where(eq(organizationMember.userId, input.userId)).limit(1);
    if (!agency) {
      await db.delete(session).where(eq(session.userId, input.userId));
      await revokeInvitations(db, input.userId);
    }
  }
  const [removedUser] = await db.select({ email: user.email }).from(user).where(eq(user.id, input.userId)).limit(1);
  await recordAudit({
    actor,
    organizationId: access.site.organizationId,
    siteId: access.site.id,
    action: "member.remove",
    target: removedUser?.email ?? input.userId,
    ip,
  });
}
