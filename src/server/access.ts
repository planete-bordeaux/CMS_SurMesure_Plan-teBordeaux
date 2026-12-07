import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { organization, organizationMember, site, siteMember, type Site } from "@/lib/db/schema";
import { can, type Permission, type Role } from "@/lib/security/permissions";
import { forbidden, notFound } from "./errors";

/**
 * Contrôle d'accès — appelé par CHAQUE page, action et route qui touche un site.
 * Ne dépend pas de Next : testable directement (voir tests/isolation.test.ts).
 */

export type Actor = { id: string; email: string; name: string };

export type SiteAccess = {
  site: Site;
  role: Role;
  /** Vrai si le rôle vient de l'agence (owner/admin de l'organisation). */
  viaAgency: boolean;
};

const RANK: Record<Role, number> = { viewer: 0, editor: 1, admin: 2, owner: 3 };

export async function orgRoles(actor: Actor) {
  return db
    .select({ organizationId: organizationMember.organizationId, role: organizationMember.role })
    .from(organizationMember)
    .where(eq(organizationMember.userId, actor.id));
}

/** Organisations dont la personne fait partie de l'agence (owner / admin). */
export async function agencyOrganizations(actor: Actor) {
  return db
    .select({ id: organization.id, name: organization.name, slug: organization.slug, role: organizationMember.role })
    .from(organizationMember)
    .innerJoin(organization, eq(organization.id, organizationMember.organizationId))
    .where(eq(organizationMember.userId, actor.id));
}

/** Tous les sites accessibles, avec le rôle effectif (le plus élevé). */
export async function listAccessibleSites(actor: Actor): Promise<SiteAccess[]> {
  const orgs = await orgRoles(actor);
  const byOrg = new Map(orgs.map((o) => [o.organizationId, o.role]));

  const agencySites = orgs.length
    ? await db
        .select()
        .from(site)
        .where(and(inArray(site.organizationId, [...byOrg.keys()]), isNull(site.archivedAt)))
    : [];

  const memberSites = await db
    .select({ site, role: siteMember.role })
    .from(siteMember)
    .innerJoin(site, eq(site.id, siteMember.siteId))
    .where(and(eq(siteMember.userId, actor.id), isNull(site.archivedAt)));

  const result = new Map<string, SiteAccess>();
  for (const s of agencySites) result.set(s.id, { site: s, role: byOrg.get(s.organizationId)!, viaAgency: true });
  for (const { site: s, role } of memberSites) {
    const existing = result.get(s.id);
    if (!existing || RANK[role] > RANK[existing.role]) result.set(s.id, { site: s, role, viaAgency: false });
  }
  return [...result.values()].sort((a, b) => a.site.name.localeCompare(b.site.name, "fr"));
}

export async function getSiteAccess(actor: Actor, siteSlug: string): Promise<SiteAccess | null> {
  if (typeof siteSlug !== "string" || !/^[a-z0-9-]{1,80}$/.test(siteSlug)) return null;
  const [found] = await db
    .select()
    .from(site)
    .where(and(eq(site.slug, siteSlug), isNull(site.archivedAt)))
    .limit(1);
  if (!found) return null;

  const [orgRole] = await db
    .select({ role: organizationMember.role })
    .from(organizationMember)
    .where(and(eq(organizationMember.organizationId, found.organizationId), eq(organizationMember.userId, actor.id)))
    .limit(1);
  if (orgRole) return { site: found, role: orgRole.role, viaAgency: true };

  const [membership] = await db
    .select({ role: siteMember.role })
    .from(siteMember)
    .where(and(eq(siteMember.siteId, found.id), eq(siteMember.userId, actor.id)))
    .limit(1);
  return membership ? { site: found, role: membership.role, viaAgency: false } : null;
}

/**
 * Exige un accès au site avec une permission donnée.
 * Sans accès du tout : « introuvable » (on ne révèle pas l'existence du site).
 * Avec accès mais sans la permission : « droits insuffisants ».
 */
export async function requireSiteAccess(actor: Actor, siteSlug: string, permission: Permission = "site:read") {
  const access = await getSiteAccess(actor, siteSlug);
  if (!access) throw notFound("Ce site");
  if (!can(access.role, permission)) throw forbidden();
  return access;
}
