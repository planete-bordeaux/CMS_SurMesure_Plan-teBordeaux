import "server-only";
import { createAppAuth } from "@octokit/auth-app";
import { Octokit } from "@octokit/rest";
import { githubCredentials, type GithubCredentials } from "./credentials";

/**
 * Clients Octokit de la GitHub App Triaina.
 * - appClient : authentifié en tant qu'application (JWT) → /app/…
 * - installationClient : jeton d'installation (renouvelé et mis en cache par @octokit/auth-app).
 * Les requêtes GET passent par un cache ETag : une réponse 304 ne consomme pas de quota.
 */

export type GithubApi = Pick<Octokit, "request">;

const etagCache = new Map<string, { etag: string; data: unknown; headers: Record<string, unknown> }>();
const MAX_ETAGS = 3000;

function withEtagCache(octokit: Octokit, scope: string) {
  octokit.hook.wrap("request", async (request, options) => {
    const isGet = (options.method ?? "GET").toUpperCase() === "GET";
    const params = Object.entries(options).filter(([k]) => !["method", "url", "headers", "request", "baseUrl", "mediaType"].includes(k));
    const key = isGet ? `${scope}:${options.url}:${JSON.stringify(params)}` : "";
    const cached = isGet ? etagCache.get(key) : undefined;
    if (cached) options.headers = { ...options.headers, "if-none-match": cached.etag };
    try {
      const response = await request(options);
      const etag = response.headers.etag;
      if (isGet && etag) {
        if (etagCache.size > MAX_ETAGS) etagCache.delete(etagCache.keys().next().value!);
        etagCache.set(key, { etag, data: response.data, headers: response.headers });
      }
      return response;
    } catch (error) {
      if (cached && (error as { status?: number }).status === 304) {
        return { status: 200, url: options.url, headers: cached.headers, data: cached.data } as Awaited<ReturnType<typeof request>>;
      }
      throw error;
    }
  });
  return octokit;
}

async function requireCredentials(): Promise<GithubCredentials> {
  const credentials = await githubCredentials();
  if (!credentials) throw new Error("La GitHub App n'est pas encore configurée.");
  return credentials;
}

let app: { appId: string; client: Octokit } | null = null;
export async function appClient(): Promise<Octokit> {
  const { appId, privateKey } = await requireCredentials();
  if (app?.appId !== appId) {
    app = { appId, client: withEtagCache(new Octokit({ authStrategy: createAppAuth, auth: { appId, privateKey }, userAgent: "triaina-cms" }), `app${appId}`) };
  }
  return app.client;
}

const installations = new Map<string, Octokit>();
export async function installationClient(installationId: number): Promise<Octokit> {
  const { appId, privateKey } = await requireCredentials();
  const key = `${appId}:${installationId}`;
  let client = installations.get(key);
  if (!client) {
    client = withEtagCache(
      new Octokit({ authStrategy: createAppAuth, auth: { appId, privateKey, installationId }, userAgent: "triaina-cms" }),
      `i${installationId}`,
    );
    installations.set(key, client);
  }
  return client;
}

export async function installUrl(state: string) {
  const credentials = await githubCredentials();
  if (!credentials?.slug) return null;
  return `https://github.com/apps/${credentials.slug}/installations/new?state=${encodeURIComponent(state)}`;
}
