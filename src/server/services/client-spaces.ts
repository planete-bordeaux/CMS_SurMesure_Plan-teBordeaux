import "server-only";
import { and, count, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db/client";
import { organization, organizationMember, site, user } from "@/lib/db/schema";
import { createInvitation, hasPassword } from "@/lib/auth/accounts";
import { env } from "@/lib/env";
import { slugify } from "@/lib/content/text";
import { can } from "@/lib/security/permissions";
import type { Actor } from "../access";
import { recordAudit } from "../audit";
import { AppError, forbidden, notFound } from "../errors";

/**
 * Espaces clients : une organisation par client, isolée des autres (mêmes règles que l'agence, voir access.ts).
 * L'agence (rôle owner) crée l'espace et y reste propriétaire ; le client y est administrateur : il connecte lui-même
 * ses sites depuis son GitHub (GitHub App installée sur SON compte), invite ses collègues et règle ses sites, sans
 * voir les autres clients ni pouvoir changer la GitHub App du CMS (réservée au rôle owner, `org:manage`).
 */

const invitationUrl = (token: string) => `${env.appUrl}/invitation/${token}`;

/** Organisations où la personne est propriétaire (agence). */
async function ownedOrganizations(actor: Actor) {
  const rows = await db
    .select({ organizationId: organizationMember.organizationId, role: organizationMember.role })
    .from(organizationMember)
    .where(eq(organizationMember.userId, actor.id));
  return rows.filter((r) => can(r.role, "org:manage")).map((r) => r.organizationId);
}

async function requireAgencyOwner(actor: Actor) {
  const owned = await ownedOrganizations(actor);
  if (owned.length === 0) throw forbidden("Seule l'agence peut gérer les espaces clients.");
  return owned;
}

export async function listClientSpaces(actor: Actor) {
  const owned = await ownedOrganizations(actor);
  if (owned.length === 0) return null;
  const orgs = await db.select().from(organization).where(inArray(organization.id, owned));
  const members = await db
    .select({ organizationId: organizationMember.organizationId, role: organizationMember.role, userId: user.id, email: user.email, name: user.name })
    .from(organizationMember)
    .innerJoin(user, eq(user.id, organizationMember.userId))
    .where(inArray(organizationMember.organizationId, owned));
  const sites = await db.select({ organizationId: site.organizationId, n: count() }).from(site).where(inArray(site.organizationId, owned)).groupBy(site.organizationId);
  return orgs
    .map((org) => ({
      id: org.id,
      name: org.name,
      slug: org.slug,
      sites: sites.find((s) => s.organizationId === org.id)?.n ?? 0,
      admins: members.filter((m) => m.organizationId === org.id && m.role === "admin").map((m) => ({ userId: m.userId, email: m.email, name: m.name })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

const spaceInput = z.object({
  name: z.string().trim().min(2, "Donnez un nom à l'espace.").max(80),
  email: z.string().trim().toLowerCase().email("Adresse e-mail invalide."),
  personName: z.string().trim().max(80).optional(),
});

/**
 * Crée un espace client et y invite son administrateur. Renvoie le lien d'activation à lui transmettre (7 jours,
 * usage unique), ou null s'il a déjà un compte avec mot de passe (l'espace s'ajoute à son compte).
 */
export async function createClientSpace(actor: Actor, raw: unknown, ip?: string | null) {
  await requireAgencyOwner(actor);
  const input = spaceInput.parse(raw);
  if (env.adminEmail && input.email === env.adminEmail) throw new AppError("Cette adresse est celle de l'agence.");

  const base = slugify(input.name) || "client";
  const taken = new Set((await db.select({ slug: organization.slug }).from(organization)).map((o) => o.slug));
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;

  const [existing] = await db.select().from(user).where(eq(user.email, input.email)).limit(1);
  const userId = existing?.id ?? crypto.randomUUID();
  if (!existing) {
    await db.insert(user).values({ id: userId, email: input.email, name: input.personName || input.email.split("@")[0]!, emailVerified: false });
  }

  const [created] = await db.insert(organization).values({ name: input.name, slug }).returning();
  await db.insert(organizationMember).values([
    { organizationId: created!.id, userId: actor.id, role: "owner" },
    { organizationId: created!.id, userId, role: "admin" },
  ]);
  const inviteUrl = env.authMode === "password" && !(await hasPassword(db, userId)) ? invitationUrl(await createInvitation(db, userId)) : null;
  await recordAudit({ actor, organizationId: created!.id, action: "space.create", target: input.name, meta: { admin: input.email, link: inviteUrl !== null }, ip });
  return { slug, inviteUrl };
}

/** Nouveau lien d'activation pour l'administrateur d'un espace (lien expiré, mot de passe oublié). */
export async function clientSpaceLink(actor: Actor, raw: unknown, ip?: string | null) {
  const owned = await requireAgencyOwner(actor);
  if (env.authMode !== "password") throw new AppError("Les liens d'activation n'existent qu'avec la connexion par mot de passe.");
  const input = z.object({ organizationId: z.string().min(1), userId: z.string().min(1) }).parse(raw);
  if (!owned.includes(input.organizationId)) throw notFound("Cet espace");
  const [membership] = await db
    .select()
    .from(organizationMember)
    .where(and(eq(organizationMember.organizationId, input.organizationId), eq(organizationMember.userId, input.userId), eq(organizationMember.role, "admin")))
    .limit(1);
  if (!membership) throw notFound("Cet administrateur");
  // Personne ne reprend la main sur un compte qui a aussi accès ailleurs (autre espace qu'on ne possède pas).
  const elsewhere = await db.select({ organizationId: organizationMember.organizationId }).from(organizationMember).where(eq(organizationMember.userId, input.userId));
  if (elsewhere.some((m) => !owned.includes(m.organizationId))) throw forbidden("Ce compte a aussi accès à un espace que vous ne gérez pas.");
  const inviteUrl = invitationUrl(await createInvitation(db, input.userId));
  await recordAudit({ actor, organizationId: input.organizationId, action: "member.link", target: input.userId, ip });
  return { inviteUrl };
}
