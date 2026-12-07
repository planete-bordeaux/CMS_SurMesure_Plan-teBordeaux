import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db/client";
import { site as siteTable } from "@/lib/db/schema";
import { parseConfig } from "@/lib/config/parse";
import { addressOverride, siteAddresses } from "@/lib/config/addresses";
import { CONFIG_FILENAME } from "@/lib/config/schema";
import { checkRelativePath } from "@/lib/config/paths";
import { normalizeHex } from "@/lib/color";
import { decodeText, encodeText } from "@/lib/content/document";
import { ConflictError } from "@/lib/store/types";
import { can } from "@/lib/security/permissions";
import { requireSiteAccess, type Actor } from "../access";
import { forgetConfig, loadConfig, rawStoreFor } from "../site-store";
import { recordAudit } from "../audit";
import { AppError } from "../errors";
import { touchSiteHead } from "./content";
import { isAssistantModel } from "@/lib/assistant/models";
import { refreshSiteHead } from "./sites";

/** Réglages d'un site (agence) : identité, marque blanche, configuration du contenu. */

export async function siteSettings(actor: Actor, siteSlug: string) {
  const access = await requireSiteAccess(actor, siteSlug, "site:settings");
  const raw = await rawStoreFor(access.site);
  const file = await raw.read(CONFIG_FILENAME).catch(() => null);
  const text = file ? decodeText(file.bytes) : "";
  const result = file ? parseConfig(text) : null;
  return {
    site: access.site,
    config: { text, sha: file?.sha ?? null, result },
    canWriteConfig: can(access.role, "config:write"),
    canArchive: can(access.role, "org:manage"),
  };
}

const optionalUrl = z
  .string()
  .trim()
  .max(300)
  .refine((v) => v === "" || /^https?:\/\/[^\s]+$/.test(v), "Adresse invalide (https://…).")
  .transform((v) => v || null);

const settingsInput = z.object({
  name: z.string().trim().min(1, "Le nom est obligatoire.").max(80),
  url: optionalUrl,
  previewUrl: optionalUrl,
  accentColor: z
    .string()
    .trim()
    .transform((v) => (v ? normalizeHex(v) : null))
    .refine((v) => v !== undefined, "Couleur invalide."),
  logoUrl: z
    .string()
    .trim()
    .max(300)
    .refine((v) => v === "" || /^https:\/\//.test(v) || !checkRelativePath(v), "Logo invalide.")
    .transform((v) => v || null),
});

export async function updateSiteSettings(actor: Actor, siteSlug: string, raw: unknown, ip?: string | null) {
  const access = await requireSiteAccess(actor, siteSlug, "site:settings");
  const input = settingsInput.parse(raw);
  // Adresses : vides ou identiques à triaina.config.yml → le CMS suit la configuration ; sinon elles la remplacent.
  const store = await rawStoreFor(access.site);
  const { result } = await loadConfig(store, access.site.id).catch(() => ({ result: null }));
  const { configured } = siteAddresses(result?.ok ? result.config : null, { url: null, previewUrl: null });
  const url = addressOverride(input.url, configured.url);
  const previewUrl = addressOverride(input.previewUrl, configured.previewUrl);
  await db
    .update(siteTable)
    .set({ ...input, url: url.value, urlOverride: url.override, previewUrl: previewUrl.value, previewUrlOverride: previewUrl.override })
    .where(eq(siteTable.id, access.site.id));
  await recordAudit({ actor, organizationId: access.site.organizationId, siteId: access.site.id, action: "site.update", meta: { fields: Object.keys(input) }, ip });
}

/** Fenêtre Claude : modèle utilisé pour ce site (agence). Chaîne vide = modèle par défaut du CMS. */
export async function updateAssistantModel(actor: Actor, siteSlug: string, raw: unknown, ip?: string | null) {
  const access = await requireSiteAccess(actor, siteSlug, "site:settings");
  const model = z
    .string()
    .refine((v) => v === "" || isAssistantModel(v), "Modèle inconnu.")
    .parse(raw);
  await db.update(siteTable).set({ assistantModel: model || null }).where(eq(siteTable.id, access.site.id));
  await recordAudit({ actor, organizationId: access.site.organizationId, siteId: access.site.id, action: "site.update", meta: { assistantModel: model || "défaut" }, ip });
}

export async function saveConfig(actor: Actor, siteSlug: string, input: { text: string; baseSha: string | null }, ip?: string | null) {
  const access = await requireSiteAccess(actor, siteSlug, "config:write");
  if (input.text.length > 200_000) throw new AppError("Configuration trop volumineuse.");
  const result = parseConfig(input.text);
  if (!result.ok) throw new AppError("La configuration contient des erreurs : corrigez-les avant d'enregistrer.", "invalid", result.issues);
  const raw = await rawStoreFor(access.site);
  const message = "Mise à jour de la configuration du CMS";
  try {
    const commit = await raw.commit({
      message,
      author: { name: actor.name || actor.email, email: actor.email },
      changes: [{ path: CONFIG_FILENAME, bytes: encodeText(input.text.endsWith("\n") ? input.text : `${input.text}\n`) }],
      expected: { [CONFIG_FILENAME]: input.baseSha },
    });
    await loadConfig(raw, access.site.id);
    await touchSiteHead(access.site.id, commit, actor, message);
    await recordAudit({ actor, organizationId: access.site.organizationId, siteId: access.site.id, action: "config.update", commitSha: commit.sha, ip });
    return { sha: commit.sha };
  } catch (error) {
    if (error instanceof ConflictError) throw new AppError("La configuration a été modifiée entre-temps. Rechargez la page.", "conflict");
    throw error;
  }
}

export async function archiveSite(actor: Actor, siteSlug: string, ip?: string | null) {
  const access = await requireSiteAccess(actor, siteSlug, "org:manage");
  await db.update(siteTable).set({ archivedAt: new Date() }).where(eq(siteTable.id, access.site.id));
  await recordAudit({ actor, organizationId: access.site.organizationId, siteId: access.site.id, action: "site.update", meta: { archived: true }, ip });
}

/**
 * Retire définitivement un site du CMS : sa connexion, ses membres et son journal. Le dépôt Git du site
 * (son contenu, son historique) n'est JAMAIS touché. Il faut retaper le nom du site pour confirmer.
 * La trace de la suppression est gardée au niveau de l'organisation (le journal du site disparaît avec lui).
 */
export async function deleteSite(actor: Actor, siteSlug: string, confirmName: string, ip?: string | null) {
  const access = await requireSiteAccess(actor, siteSlug, "org:manage");
  const norm = (value: string) => value.normalize("NFC").trim().toLowerCase();
  if (norm(confirmName) !== norm(access.site.name)) throw new AppError("Le nom saisi ne correspond pas au nom du site.", "invalid");
  await recordAudit({
    actor,
    organizationId: access.site.organizationId,
    siteId: null,
    action: "site.delete",
    target: access.site.slug,
    meta: { name: access.site.name, store: access.site.storeKind, repo: access.site.repoOwner ? `${access.site.repoOwner}/${access.site.repoName}` : null },
    ip,
  });
  await db.delete(siteTable).where(eq(siteTable.id, access.site.id));
}

/**
 * « Actualiser » : relit le dépôt (dernier commit de la branche suivie, état de publication) et recharge la
 * configuration du site. Utile quand le dépôt a été modifié hors du CMS (développeur, autre branche fusionnée).
 */
export async function refreshSite(actor: Actor, siteSlug: string) {
  // Relire le dépôt interroge GitHub sans limite de fréquence : réservé à qui peut modifier le site (pas aux lecteurs).
  const access = await requireSiteAccess(actor, siteSlug, "content:write");
  forgetConfig(access.site.id);
  const site = await refreshSiteHead(access.site, { force: true });
  const raw = await rawStoreFor(site);
  const loaded = await loadConfig(raw, site.id);
  const entries = loaded.found && loaded.result.ok ? loaded.result.config.content.length : null;
  return {
    branch: site.branch,
    sha: site.headSha,
    date: site.headAt ? site.headAt.toISOString() : null,
    author: site.headAuthor,
    message: site.headMessage,
    entries,
    configFound: loaded.found,
    configErrors: loaded.found && !loaded.result.ok ? loaded.result.issues.length : 0,
    configWarnings: loaded.found ? loaded.result.warnings.length : 0,
  };
}

/** Branches du dépôt GitHub du site (pour changer la branche suivie). */
export async function siteBranches(actor: Actor, siteSlug: string) {
  const access = await requireSiteAccess(actor, siteSlug, "org:manage");
  const { site } = access;
  if (site.storeKind !== "github" || !site.repoOwner || !site.repoName || !site.installationId) return { branches: [], current: site.branch };
  const { installationClient } = await import("@/lib/github/client");
  const client = await installationClient(site.installationId);
  const branches = await client.paginate("GET /repos/{owner}/{repo}/branches", { owner: site.repoOwner, repo: site.repoName, per_page: 100 });
  return { branches: branches.map((b) => b.name).slice(0, 300), current: site.branch };
}

/** Change la branche suivie par le CMS : les prochains enregistrements iront sur cette branche. */
export async function changeSiteBranch(actor: Actor, siteSlug: string, branch: string, ip?: string | null) {
  const access = await requireSiteAccess(actor, siteSlug, "org:manage");
  const { branches } = await siteBranches(actor, siteSlug);
  if (!branches.includes(branch)) throw new AppError("Cette branche n'existe pas dans le dépôt.", "invalid");
  if (branch === access.site.branch) return { branch };
  await db.update(siteTable).set({ branch, headSha: null, headAt: null, headAuthor: null, headMessage: null, deployState: null, deployUrl: null }).where(eq(siteTable.id, access.site.id));
  forgetConfig(access.site.id);
  await recordAudit({ actor, organizationId: access.site.organizationId, siteId: access.site.id, action: "site.update", meta: { branch, previous: access.site.branch }, ip });
  return { branch };
}
