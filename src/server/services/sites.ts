import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { site as siteTable, type Site } from "@/lib/db/schema";
import { collectionDir } from "@/lib/config/paths";
import type { DeployStatus } from "@/lib/store/types";
import { can } from "@/lib/security/permissions";
import { agencyOrganizations, listAccessibleSites, requireSiteAccess, type Actor } from "../access";
import { openSite, rawStoreFor } from "../site-store";

/** Sites : accueil agence, tableau de bord, statut de publication. */

const lastRefresh = new Map<string, number>();

/**
 * Met à jour le cache « dernier commit + statut » d'un site (accueil agence).
 * Limité à une fois toutes les 10 secondes par site.
 */
export async function refreshSiteHead(site: Site, { force = false } = {}): Promise<Site> {
  const now = Date.now();
  if (!force && now - (lastRefresh.get(site.id) ?? 0) < 10_000) return site;
  lastRefresh.set(site.id, now);
  try {
    const raw = await rawStoreFor(site);
    const head = await raw.head();
    const status = await raw.deployStatus(head.sha);
    let headAuthor = site.headAuthor;
    let headMessage = site.headMessage;
    if (head.sha !== site.headSha) {
      const [commit] = await raw.log({ limit: 1 });
      headAuthor = commit?.author.name ?? null;
      headMessage = commit?.message.split("\n")[0] ?? null;
    }
    const patch = {
      headSha: head.sha,
      headAt: new Date(head.date),
      headAuthor,
      headMessage,
      deployState: status.state,
      deployUrl: status.url ?? site.deployUrl,
    };
    await db.update(siteTable).set(patch).where(eq(siteTable.id, site.id));
    return { ...site, ...patch };
  } catch {
    return site;
  }
}

export async function homeData(actor: Actor) {
  const [sites, orgs] = await Promise.all([listAccessibleSites(actor), agencyOrganizations(actor)]);
  return {
    sites,
    canCreate: orgs.some((o) => can(o.role, "site:create")),
    isAgency: orgs.length > 0,
  };
}

export async function siteDeployStatus(actor: Actor, siteSlug: string, sha?: string): Promise<DeployStatus & { sha: string }> {
  const access = await requireSiteAccess(actor, siteSlug);
  const raw = await rawStoreFor(access.site);
  const target = sha && /^[0-9a-f]{40}$/.test(sha) ? sha : (await raw.head()).sha;
  const status = await raw.deployStatus(target);
  if (target === access.site.headSha && status.state !== access.site.deployState) {
    await db.update(siteTable).set({ deployState: status.state, deployUrl: status.url ?? access.site.deployUrl }).where(eq(siteTable.id, access.site.id));
  }
  return { ...status, sha: target };
}

export async function siteDashboard(actor: Actor, siteSlug: string) {
  const access = await requireSiteAccess(actor, siteSlug);
  const opened = await openSite(access);
  const [head, recent] = await Promise.all([opened.store.head(), opened.store.log({ limit: 8 })]);
  const status = await opened.raw.deployStatus(head.sha);

  const counts = await Promise.all(
    opened.config.content.map(async (entry) => {
      if (entry.type === "file") return { name: entry.name, count: entry.localized ? opened.config.site.locales.length : 1 };
      const locales = entry.localized ? opened.config.site.locales : [undefined];
      const lists = await Promise.all(locales.map((l) => opened.store.list(collectionDir(entry, l)).catch(() => [])));
      return { name: entry.name, count: lists.reduce((sum, list) => sum + list.length, 0) };
    }),
  );

  let mediaCount = 0;
  if (opened.config.media) mediaCount = (await opened.store.list(opened.config.media.dir).catch(() => [])).length;

  return {
    config: opened.config,
    head,
    status,
    recent,
    counts: Object.fromEntries(counts.map((c) => [c.name, c.count])),
    mediaCount,
    role: access.role,
  };
}
