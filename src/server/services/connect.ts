import "server-only";
import { timingSafeEqual } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db/client";
import { githubInstallation, organization, organizationMember, site as siteTable } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { canStoreSecrets, githubCredentials, saveGithubCredentials, SECRET_BOX_MISSING } from "@/lib/github/credentials";
import { parseConfig, type ConfigResult } from "@/lib/config/parse";
import { CONFIG_FILENAME } from "@/lib/config/schema";
import { decodeText, encodeText } from "@/lib/content/document";
import { convertPagesCms, PAGES_CMS_FILENAME } from "@/lib/config/pages-cms";
import { slugify } from "@/lib/content/text";
import { normalizeHex } from "@/lib/color";
import { addressOverride } from "@/lib/config/addresses";
import { can } from "@/lib/security/permissions";
import { LocalStore } from "@/lib/store/local-store";
import type { ContentStore } from "@/lib/store/types";
import { type Actor } from "../access";
import { recordAudit } from "../audit";
import { AppError, forbidden, notFound } from "../errors";
import { localReposAllowed, resolveLocalPath } from "../site-store";

/**
 * Connexion d'un site : installation de la GitHub App, choix du dépôt et de
 * la branche, validation de triaina.config.yml, création du site.
 */

async function creatorOrgs(actor: Actor) {
  const rows = await db
    .select({ organizationId: organizationMember.organizationId, role: organizationMember.role })
    .from(organizationMember)
    .where(eq(organizationMember.userId, actor.id));
  return rows.filter((r) => can(r.role, "site:create")).map((r) => r.organizationId);
}

async function requireCreator(actor: Actor) {
  const orgs = await creatorOrgs(actor);
  if (orgs.length === 0) throw forbidden("Seule l'agence peut connecter un site.");
  return orgs;
}

/** Vrai si la personne est propriétaire (agence) d'au moins une organisation. */
async function isAgencyOwner(actor: Actor) {
  const roles = await db.select({ role: organizationMember.role }).from(organizationMember).where(eq(organizationMember.userId, actor.id));
  return roles.some((r) => can(r.role, "org:manage"));
}

export async function connectionContext(actor: Actor) {
  const orgs = await requireCreator(actor);
  const credentials = await githubCredentials();
  const installations = credentials
    ? await db.select().from(githubInstallation).where(inArray(githubInstallation.organizationId, orgs))
    : [];
  const owner = await isAgencyOwner(actor);
  // Espaces où la personne peut connecter un site (agence, espaces clients) : choisi en tête de l'assistant.
  const organizations = await db.select({ id: organization.id, name: organization.name }).from(organization).where(inArray(organization.id, orgs));
  return {
    organizationId: orgs[0]!,
    organizations: orgs.map((id) => ({ id, name: organizations.find((o) => o.id === id)?.name ?? id })),
    github: Boolean(credentials),
    appSlug: credentials?.slug ?? null,
    appOwner: credentials?.owner ?? null,
    canCreateApp: owner,
    installations: installations.map((i) => ({ id: i.id, account: i.accountLogin, type: i.accountType, organizationId: i.organizationId })),
    // Dépôts sur le serveur du CMS : agence seulement (jamais un client).
    localAllowed: localReposAllowed() && owner,
  };
}

/** Durée pendant laquelle un client peut rattacher une installation GitHub qu'il vient de faire. */
const FRESH_INSTALLATION_MS = 30 * 60 * 1000;

// ——— État signé pour l'installation GitHub (anti-CSRF) ———

const encoder = new TextEncoder();
const b64url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");

/** Comparaison de signatures à temps constant. */
function sameSignature(given: string, expected: string) {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function hmac(payload: string) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(env.authSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(payload))));
}

export async function createInstallState(actor: Actor, organizationId: string) {
  const orgs = await requireCreator(actor);
  if (!orgs.includes(organizationId)) throw forbidden();
  const payload = b64url(encoder.encode(JSON.stringify({ o: organizationId, u: actor.id, e: Date.now() + 30 * 60 * 1000 })));
  return `${payload}.${await hmac(payload)}`;
}

export async function completeInstallation(actor: Actor, installationId: number, state: string) {
  const [payload, signature] = state.split(".");
  if (!payload || !signature || !sameSignature(signature, await hmac(payload))) throw forbidden("Lien d'installation invalide.");
  const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { o: string; u: string; e: number };
  if (data.u !== actor.id || data.e < Date.now()) throw forbidden("Lien d'installation expiré : recommencez depuis le CMS.");
  const orgs = await requireCreator(actor);
  if (!orgs.includes(data.o)) throw forbidden();

  // Client (espace client, sans `org:manage`) : l'identifiant d'installation vient de l'adresse de retour de GitHub,
  // il ne prouve rien. On n'accepte qu'une installation qui n'appartient à aucun autre espace et qui vient d'être faite
  // (sinon un client pourrait rattacher l'installation d'un autre et lire ses dépôts). L'agence garde la main.
  const owner = await isAgencyOwner(actor);
  const [bound] = await db.select().from(githubInstallation).where(eq(githubInstallation.id, installationId)).limit(1);
  if (!owner && bound && bound.organizationId !== data.o) throw forbidden("Cette installation GitHub appartient à un autre espace.");
  const { appClient } = await import("@/lib/github/client");
  const { data: installation } = await (await appClient()).request("GET /app/installations/{installation_id}", { installation_id: installationId });
  const account = installation.account as { login?: string; slug?: string; type?: string } | null;
  if (!owner && !bound) {
    const createdAt = Date.parse(String((installation as { created_at?: string }).created_at ?? ""));
    if (!(createdAt > Date.now() - FRESH_INSTALLATION_MS)) throw forbidden("Installez la GitHub App depuis le CMS puis revenez directement.");
  }
  const values = {
    id: installationId,
    organizationId: data.o,
    accountLogin: account?.login ?? account?.slug ?? "?",
    accountType: account?.type ?? "Organization",
  };
  await db.insert(githubInstallation).values(values).onConflictDoUpdate({ target: githubInstallation.id, set: { organizationId: data.o, accountLogin: values.accountLogin } });
  return values;
}

// ——— Création de la GitHub App en un clic (flux « manifest » de GitHub) ———

async function signState(payload: Record<string, unknown>) {
  const body = b64url(encoder.encode(JSON.stringify({ ...payload, e: Date.now() + 60 * 60 * 1000 })));
  return `${body}.${await hmac(body)}`;
}

async function readState<T extends Record<string, unknown>>(state: string): Promise<T & { e: number }> {
  const [body, signature] = state.split(".");
  if (!body || !signature || !sameSignature(signature, await hmac(body))) throw forbidden("Lien invalide.");
  const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T & { e: number };
  if (data.e < Date.now()) throw forbidden("Lien expiré : recommencez depuis le CMS.");
  return data;
}

export async function prepareAppManifest(actor: Actor, raw: unknown) {
  const input = z
    .object({ owner: z.string().trim().regex(/^[A-Za-z0-9-]{1,39}$/, "Nom de compte GitHub invalide."), kind: z.enum(["organization", "user"]), name: z.string().trim().min(3).max(34) })
    .parse(raw);
  const orgs = await requireCreator(actor);
  const roles = await db.select({ role: organizationMember.role }).from(organizationMember).where(eq(organizationMember.userId, actor.id));
  if (!roles.some((r) => can(r.role, "org:manage"))) throw forbidden("Seul le propriétaire de l'agence peut créer la GitHub App.");
  // Refus AVANT GitHub : le code de création ne sert qu'une fois, la clé privée serait perdue.
  if (!canStoreSecrets()) throw new AppError(SECRET_BOX_MISSING, "unavailable");
  const state = await signState({ u: actor.id, o: orgs[0], k: "manifest" });
  const manifest = {
    name: input.name,
    url: "https://www.triaina.fr",
    description: "CMS Planète Bordeaux × Triaina : modification des contenus de planete-bordeaux.fr, commit par commit.",
    hook_attributes: { url: "https://www.triaina.fr", active: false },
    redirect_url: `${env.appUrl}/api/github/manifest`,
    setup_url: `${env.appUrl}/api/github/setup`,
    setup_on_update: true,
    public: false,
    // Lecture seule sauf le contenu ; « deployments » : statut de publication Railway (API Deployments).
    default_permissions: { contents: "write", metadata: "read", checks: "read", statuses: "read", deployments: "read" },
    default_events: [],
  };
  const base = input.kind === "organization" ? `https://github.com/organizations/${input.owner}/settings/apps/new` : "https://github.com/settings/apps/new";
  return { action: `${base}?state=${encodeURIComponent(state)}`, manifest: JSON.stringify(manifest) };
}

export async function completeAppManifest(actor: Actor, code: string, state: string) {
  const data = await readState<{ u: string; k: string }>(state);
  if (data.k !== "manifest" || data.u !== actor.id) throw forbidden("Lien invalide.");
  if (!/^[\w-]{10,100}$/.test(code)) throw new AppError("Code GitHub invalide.");
  if (!canStoreSecrets()) throw new AppError(SECRET_BOX_MISSING, "unavailable");
  const response = await fetch(`https://api.github.com/app-manifests/${code}/conversions`, {
    method: "POST",
    headers: { accept: "application/vnd.github+json", "user-agent": "triaina-cms", "x-github-api-version": "2022-11-28" },
  });
  if (!response.ok) throw new AppError(`GitHub a refusé la création (${response.status}). Le lien est valable une heure : recommencez.`);
  const app = (await response.json()) as { id: number; slug: string; pem: string; owner?: { login?: string } };
  await saveGithubCredentials({ appId: String(app.id), slug: app.slug, privateKey: app.pem, owner: app.owner?.login ?? null });
  const orgs = await creatorOrgs(actor);
  await recordAudit({ actor, organizationId: orgs[0]!, action: "config.update", target: `GitHub App ${app.slug}` });
  return { slug: app.slug };
}

export async function createTestBranch(actor: Actor, raw: unknown) {
  const input = z
    .object({
      installationId: z.number().int().positive(),
      owner: z.string().regex(/^[\w.-]{1,100}$/),
      repo: z.string().regex(/^[\w.-]{1,100}$/),
      from: z.string().min(1).max(200),
      name: z.string().trim().regex(/^[\w./-]{1,100}$/, "Nom de branche invalide."),
    })
    .parse(raw);
  const { client } = await requireInstallation(actor, input.installationId);
  const { data: base } = await client.request("GET /repos/{owner}/{repo}/git/ref/{ref}", { owner: input.owner, repo: input.repo, ref: `heads/${input.from}` });
  try {
    await client.request("POST /repos/{owner}/{repo}/git/refs", { owner: input.owner, repo: input.repo, ref: `refs/heads/${input.name}`, sha: base.object.sha });
  } catch (error) {
    if ((error as { status?: number }).status === 422) throw new AppError("Cette branche existe déjà : choisissez-la dans la liste.");
    throw error;
  }
  return { name: input.name };
}

async function requireInstallation(actor: Actor, installationId: number) {
  const orgs = await requireCreator(actor);
  const [row] = await db
    .select()
    .from(githubInstallation)
    .where(and(eq(githubInstallation.id, installationId), inArray(githubInstallation.organizationId, orgs)))
    .limit(1);
  if (!row) throw notFound("Cette installation GitHub");
  const { installationClient } = await import("@/lib/github/client");
  return { row, client: await installationClient(installationId) };
}

export async function listRepositories(actor: Actor, installationId: number) {
  const { client } = await requireInstallation(actor, installationId);
  const repos = await client.paginate("GET /installation/repositories", { per_page: 100 });
  return repos
    .map((r) => ({ owner: r.owner.login, name: r.name, fullName: r.full_name, private: r.private, defaultBranch: r.default_branch, updatedAt: r.pushed_at ?? r.updated_at }))
    .sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")));
}

const repoRef = z.object({
  installationId: z.number().int().positive(),
  owner: z.string().regex(/^[\w.-]{1,100}$/),
  repo: z.string().regex(/^[\w.-]{1,100}$/),
  branch: z.string().min(1).max(200).optional(),
});

export async function listBranches(actor: Actor, raw: unknown) {
  const input = repoRef.parse(raw);
  const { client } = await requireInstallation(actor, input.installationId);
  const branches = await client.paginate("GET /repos/{owner}/{repo}/branches", { owner: input.owner, repo: input.repo, per_page: 100 });
  return branches.map((b) => b.name).slice(0, 300);
}

export type RepoValidation = {
  found: boolean;
  result: ConfigResult | null;
  suggestion: { name: string; url: string | null; previewUrl: string | null };
  /** Configuration Pages CMS trouvée et convertie (migration proposée). */
  pagesCms?: { yaml: string; notes: string[]; valid: boolean };
};

async function validateStore(store: ContentStore, fallbackName: string): Promise<RepoValidation> {
  const file = await store.read(CONFIG_FILENAME);
  if (!file) {
    const legacy = await store.read(PAGES_CMS_FILENAME).catch(() => null);
    let pagesCms: RepoValidation["pagesCms"];
    if (legacy) {
      try {
        const migration = convertPagesCms(decodeText(legacy.bytes), fallbackName, { builtSiteDir: await detectBuiltSite(store) });
        pagesCms = { ...migration, valid: parseConfig(migration.yaml).ok };
      } catch {}
    }
    return { found: false, result: null, suggestion: { name: fallbackName, url: null, previewUrl: null }, pagesCms };
  }
  const result = parseConfig(decodeText(file.bytes));
  return {
    found: true,
    result,
    suggestion: result.ok
      ? { name: result.config.site.name, url: result.config.site.url ?? null, previewUrl: result.config.site.preview_url ?? null }
      : { name: fallbackName, url: null, previewUrl: null },
  };
}

export async function validateRepository(actor: Actor, raw: unknown): Promise<RepoValidation> {
  const input = repoRef.required({ branch: true }).parse(raw);
  const { client } = await requireInstallation(actor, input.installationId);
  const { GitHubStore } = await import("@/lib/github/github-store");
  return validateStore(new GitHubStore(client, input.owner, input.repo, input.branch), input.repo);
}

export async function validateLocalRepository(actor: Actor, raw: unknown): Promise<RepoValidation> {
  await requireCreator(actor);
  if (!localReposAllowed()) throw new AppError("Les dépôts locaux sont désactivés sur ce serveur.");
  if (!(await isAgencyOwner(actor))) throw forbidden("Les dépôts locaux sont réservés à l'agence.");
  const input = z.object({ path: z.string().min(1).max(500), branch: z.string().min(1).max(200) }).parse(raw);
  const store = new LocalStore(resolveLocalPath(input.path), input.branch);
  try {
    await store.head();
  } catch {
    throw new AppError("Aucun dépôt git à cet emplacement (ou branche introuvable).");
  }
  return validateStore(store, input.path.split("/").pop() ?? "Site");
}

/** Dossier du site généré s'il est versionné dans le dépôt (ex. Hôtel Vernet : « site »). */
async function detectBuiltSite(store: ContentStore): Promise<string | null> {
  for (const dir of ["site", "dist", "public", "_site", "build", "out", "docs"]) {
    if (await store.read(`${dir}/index.html`).catch(() => null)) return dir;
  }
  return null;
}

/** Crée triaina.config.yml à partir du .pages.yml du dépôt (un commit, au nom de l'agence). */
export async function migratePagesCms(actor: Actor, raw: unknown, ip?: string | null) {
  const orgs = await requireCreator(actor);
  const source = z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("github"), installationId: z.number().int().positive(), owner: z.string(), repo: z.string(), branch: z.string().min(1) }),
      z.object({ kind: z.literal("local"), path: z.string().min(1), branch: z.string().min(1) }),
    ])
    .parse(raw);
  let store: ContentStore;
  if (source.kind === "github") {
    const { client } = await requireInstallation(actor, source.installationId);
    const { GitHubStore } = await import("@/lib/github/github-store");
    store = new GitHubStore(client, source.owner, source.repo, source.branch);
  } else {
    if (!localReposAllowed()) throw new AppError("Les dépôts locaux sont désactivés sur ce serveur.");
    if (!(await isAgencyOwner(actor))) throw forbidden("Les dépôts locaux sont réservés à l'agence.");
    store = new LocalStore(resolveLocalPath(source.path), source.branch);
  }
  const legacy = await store.read(PAGES_CMS_FILENAME);
  if (!legacy) throw new AppError("Aucun fichier .pages.yml dans ce dépôt.");
  const migration = convertPagesCms(decodeText(legacy.bytes), source.kind === "github" ? source.repo : "Mon site", { builtSiteDir: await detectBuiltSite(store) });
  if (!parseConfig(migration.yaml).ok) throw new AppError("La conversion automatique n'a pas abouti : créez triaina.config.yml à la main.");
  const commit = await store.commit({
    message: "Ajout de triaina.config.yml (migration depuis Pages CMS)",
    author: { name: actor.name || actor.email, email: actor.email },
    changes: [{ path: CONFIG_FILENAME, bytes: encodeText(migration.yaml) }],
    expected: { [CONFIG_FILENAME]: null },
  });
  await recordAudit({ actor, organizationId: orgs[0]!, action: "config.update", target: CONFIG_FILENAME, commitSha: commit.sha, meta: { migratedFrom: PAGES_CMS_FILENAME }, ip });
  return { notes: migration.notes };
}

const siteInput = z.object({
  name: z.string().trim().min(1, "Donnez un nom au site.").max(80),
  url: z.string().trim().refine((v) => v === "" || /^https?:\/\/\S+$/.test(v), "Adresse invalide."),
  previewUrl: z.string().trim().refine((v) => v === "" || /^https?:\/\/\S+$/.test(v), "Adresse invalide."),
  accentColor: z.string().trim().refine((v) => v === "" || normalizeHex(v) !== null, "Couleur invalide."),
  source: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("github"), installationId: z.number().int().positive(), owner: z.string(), repo: z.string(), branch: z.string().min(1) }),
    z.object({ kind: z.literal("local"), path: z.string().min(1), branch: z.string().min(1) }),
  ]),
});

export async function connectSite(actor: Actor, raw: unknown, ip?: string | null) {
  const input = siteInput.parse(raw);
  const orgs = await requireCreator(actor);
  const validation =
    input.source.kind === "github" ? await validateRepository(actor, input.source) : await validateLocalRepository(actor, input.source);
  if (!validation.found) throw new AppError(`Le fichier ${CONFIG_FILENAME} est introuvable dans ce dépôt.`);
  if (!validation.result?.ok) throw new AppError("La configuration contient des erreurs : corrigez-les dans le dépôt puis revalidez.");

  const organizationId = input.source.kind === "github" ? (await requireInstallation(actor, input.source.installationId)).row.organizationId : orgs[0]!;
  const base = slugify(input.name) || "site";
  const taken = new Set((await db.select({ slug: siteTable.slug }).from(siteTable)).map((s) => s.slug));
  let slug = base;
  for (let n = 2; taken.has(slug) || slug === "nouveau"; n++) slug = `${base}-${n}`;

  const [created] = await db
    .insert(siteTable)
    .values({
      organizationId,
      slug,
      name: input.name,
      // Adresses identiques à triaina.config.yml : simples copies, qui suivront la configuration.
      ...(() => {
        const url = addressOverride(input.url, validation.result.config.site.url ?? null);
        const previewUrl = addressOverride(input.previewUrl, validation.result.config.site.preview_url ?? null);
        return { url: url.value, urlOverride: url.override, previewUrl: previewUrl.value, previewUrlOverride: previewUrl.override };
      })(),
      accentColor: normalizeHex(input.accentColor) ?? null,
      storeKind: input.source.kind,
      branch: input.source.branch,
      ...(input.source.kind === "github"
        ? { repoOwner: input.source.owner, repoName: input.source.repo, installationId: input.source.installationId }
        : { localPath: input.source.path }),
    })
    .returning();
  await recordAudit({
    actor,
    organizationId,
    siteId: created!.id,
    action: "site.connect",
    target: input.source.kind === "github" ? `${input.source.owner}/${input.source.repo}@${input.source.branch}` : input.source.path,
    ip,
  });
  return { slug: created!.slug };
}
