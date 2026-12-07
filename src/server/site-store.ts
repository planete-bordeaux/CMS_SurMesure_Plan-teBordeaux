import "server-only";
import { isAbsolute, resolve } from "node:path";
import { eq } from "drizzle-orm";
import { siteAddresses } from "@/lib/config/addresses";
import { parseConfig, type ConfigResult } from "@/lib/config/parse";
import { CONFIG_FILENAME, type SiteConfig } from "@/lib/config/schema";
import { decodeText } from "@/lib/content/document";
import { db } from "@/lib/db/client";
import { site as siteTable, type Site } from "@/lib/db/schema";
import { GuardedStore } from "@/lib/store/guard";
import { LocalStore } from "@/lib/store/local-store";
import type { ContentStore } from "@/lib/store/types";
import { isAgencyRole } from "@/lib/security/permissions";
import { env } from "@/lib/env";
import { AppError } from "./errors";
import type { SiteAccess } from "./access";

/**
 * Ouvre le dépôt d'un site : store brut (local ou GitHub), config chargée
 * depuis triaina.config.yml (mise en cache par SHA), puis garde-fou.
 */

type Loaded = { sha: string; result: ConfigResult };
const configCache = new Map<string, Loaded>();

/** Oublie la configuration mise en cache d'un site (bouton « Actualiser », changement de branche). */
export function forgetConfig(cacheKey: string) {
  configCache.delete(cacheKey);
}

/** Dépôts locaux autorisés ? (développement, démo — jamais sur un hébergement partagé) */
export function localReposAllowed() {
  return !env.isProd || process.env.ALLOW_LOCAL_REPOS === "true";
}

export function resolveLocalPath(path: string) {
  return isAbsolute(path) ? path : resolve(process.cwd(), path);
}

export async function rawStoreFor(site: Site): Promise<ContentStore> {
  if (site.storeKind === "local") {
    if (!localReposAllowed()) throw new AppError("Les dépôts locaux sont désactivés sur ce serveur.", "unavailable");
    if (!site.localPath) throw new AppError("Chemin du dépôt local manquant.", "invalid");
    return new LocalStore(resolveLocalPath(site.localPath), site.branch);
  }
  const { createGithubStore } = await import("@/lib/github/github-store");
  return createGithubStore(site);
}

export async function loadConfig(raw: ContentStore, cacheKey: string, ref?: string): Promise<Loaded & { found: boolean }> {
  const file = await GuardedStore.readConfig(raw, ref);
  if (!file) return { sha: "", result: { ok: false, issues: [], warnings: [] }, found: false };
  const cached = configCache.get(cacheKey);
  if (cached?.sha === file.sha) return { ...cached, found: true };
  const loaded = { sha: file.sha, result: parseConfig(decodeText(file.bytes)) };
  configCache.set(cacheKey, loaded);
  return { ...loaded, found: true };
}

export type OpenedSite = {
  access: SiteAccess;
  store: GuardedStore;
  config: SiteConfig;
  raw: ContentStore;
};

export async function openSite(access: SiteAccess): Promise<OpenedSite> {
  const raw = await rawStoreFor(access.site);
  const { result, found } = await loadConfig(raw, access.site.id);
  if (!found) throw new AppError(`Le fichier ${CONFIG_FILENAME} est introuvable dans le dépôt.`, "invalid");
  if (!result.ok) throw new AppError("La configuration du site contient des erreurs.", "invalid", result.issues);
  await syncAddresses(access.site, result.config);
  const store = new GuardedStore(raw, result.config, { allowConfig: isAgencyRole(access.role) });
  return { access, store, config: result.config, raw };
}

/**
 * Adresses du site recopiées depuis la configuration quand elles y ont changé (voir lib/config/addresses.ts) :
 * tous les écrans qui lisent la base (tableau de bord, « Voir le site », saisons) reprennent la bonne adresse.
 */
export async function syncAddresses(site: Site, config: SiteConfig) {
  const next = siteAddresses(config, site);
  if (next.url === site.url && next.previewUrl === site.previewUrl) return;
  // Seules les copies de la configuration bougent : une adresse saisie dans le CMS reste telle quelle.
  try {
    await db.update(siteTable).set({ url: next.url, previewUrl: next.previewUrl }).where(eq(siteTable.id, site.id));
    Object.assign(site, { url: next.url, previewUrl: next.previewUrl });
  } catch (error) {
    // Jamais bloquant : l'aperçu lit de toute façon la configuration en priorité.
    console.error("Adresses du site non synchronisées", error);
  }
}
