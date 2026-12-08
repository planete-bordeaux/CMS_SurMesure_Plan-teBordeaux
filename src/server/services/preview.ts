import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { extensionOf, mediaRepoPath } from "@/lib/config/paths";
import type { SiteConfig } from "@/lib/config/schema";
import { db } from "@/lib/db/client";
import { user, type Site } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { pinnedRequest } from "@/lib/security/pinned-fetch";
import { rewriteCss, rewriteHtml, type RewriteContext } from "@/lib/preview/rewrite";
import { isPreviewHost } from "@/lib/preview/origin";
import { siteAddresses } from "@/lib/config/addresses";
import { requireSiteAccess, type Actor } from "../access";
import { localReposAllowed, openSite, type OpenedSite } from "../site-store";

/**
 * Aperçu visuel : les pages du site sont servies par le CMS sous /apercu/<jeton>/…,
 * dans une iframe « sandbox » (origine opaque : aucun accès aux cookies ni au DOM du CMS).
 *
 * Le jeton remplace le cookie de session, que le navigateur n'envoie pas depuis une
 * origine opaque : il est signé, lié à une personne et à un site, et les droits sont
 * revérifiés à chaque requête (un membre retiré perd l'aperçu immédiatement).
 */

// Jetons courts (1 à 2 h) : l'éditeur les renouvelle tant que l'écran reste ouvert (voir use-preview-token.ts).
const WINDOW = 60 * 60 * 1000;
const MAX_REMOTE_BYTES = 25 * 1024 * 1024;

const MIME: Record<string, string> = {
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  json: "application/json",
  xml: "application/xml",
  txt: "text/plain; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  eot: "application/vnd.ms-fontobject",
  mp4: "video/mp4",
  webm: "video/webm",
  pdf: "application/pdf",
  webmanifest: "application/manifest+json",
};

// ——— Script d'aperçu ———

let bridge: string | null = null;
/**
 * Script d'aperçu, intégré à la page plutôt que chargé à part : une requête de moins, et il
 * fonctionne même dans les navigateurs intégrés qui bloquent les requêtes d'une page isolée.
 */
function bridgeSource(): string {
  if (bridge === null || !env.isProd) bridge = readFileSync(join(process.cwd(), "public/triaina-preview.js"), "utf8").replace(/<\/script/gi, "<\\/script");
  return bridge;
}

// ——— Jeton ———

function signature(body: string) {
  return createHmac("sha256", env.authSecret).update(`apercu:${body}`).digest("base64url");
}

/** Fin de validité d'un jeton émis à `now` : entre 1 et 2 h plus tard. */
export function previewTokenExpiry(now = Date.now()) {
  return (Math.floor(now / WINDOW) + 2) * WINDOW;
}

/**
 * Jeton stable par tranche d'une heure (le navigateur peut garder les fichiers en cache d'une page à l'autre).
 *
 * Il n'est pas lié à la session : l'iframe isolée (origine opaque, ou PREVIEW_ORIGIN) n'envoie pas les
 * cookies du CMS. Ce qui le protège : sa courte durée, sa signature, le lien personne + site, et les droits
 * revérifiés à chaque requête. En ligne, une origine d'aperçu distincte (PREVIEW_ORIGIN) reste recommandée.
 */
export function signPreviewToken(siteSlug: string, userId: string, now = Date.now()) {
  const exp = previewTokenExpiry(now);
  const body = Buffer.from(JSON.stringify({ s: siteSlug, u: userId, e: exp })).toString("base64url");
  return `${body}.${signature(body)}`;
}

export function readPreviewToken(token: string, now = Date.now()): { site: string; user: string } | null {
  const [body, sig] = token.split(".");
  if (!body || !sig || body.length > 400) return null;
  const expected = Buffer.from(signature(body));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { s?: unknown; u?: unknown; e?: unknown };
    if (typeof data.s !== "string" || typeof data.u !== "string" || typeof data.e !== "number" || data.e < now) return null;
    return { site: data.s, user: data.u };
  } catch {
    return null;
  }
}

/** Nouveau jeton pour l'écran d'édition resté ouvert : seulement si la personne a toujours accès au site. */
export async function renewPreviewToken(actor: Actor, siteSlug: string): Promise<{ prefix: string; expiresAt: number }> {
  const access = await requireSiteAccess(actor, siteSlug);
  const now = Date.now();
  return { prefix: `/apercu/${signPreviewToken(access.site.slug, actor.id, now)}`, expiresAt: previewTokenExpiry(now) };
}

// ——— Source des pages ———

/** Adresse du site déployé à afficher (si les pages ne sont pas dans le dépôt). */
export function previewBaseUrl(site: Site, config: SiteConfig): string | null {
  const { url, previewUrl } = siteAddresses(config, site);
  return (config.preview?.url ?? previewUrl ?? url ?? null)?.replace(/\/+$/, "") ?? null;
}

/** L'aperçu visuel est-il possible pour ce site ? */
export function previewAvailable(site: Site, config: SiteConfig) {
  return Boolean(config.preview?.dir || previewBaseUrl(site, config));
}

type Fetched = { status: number; bytes: Uint8Array; type: string; etag?: string; directory?: boolean };

async function fromRepo(opened: OpenedSite, path: string): Promise<Fetched | null> {
  const dir = opened.config.preview!.dir!;
  const clean = path.replace(/^\/+/, "");
  const candidates = !clean || path.endsWith("/")
    ? [`${dir}/${clean}index.html`]
    : extensionOf(clean)
      ? [`${dir}/${clean}`]
      : [`${dir}/${clean}.html`, `${dir}/${clean}/index.html`, `${dir}/${clean}`];
  for (const candidate of candidates) {
    const file = await opened.store.readPreview(candidate).catch(() => null);
    if (file) {
      const ext = extensionOf(candidate) ?? "";
      return { status: 200, bytes: file.bytes, type: MIME[ext] ?? "application/octet-stream", etag: file.sha, directory: candidate.endsWith("/index.html") && !path.endsWith(".html") };
    }
  }
  const notFound = await opened.store.readPreview(`${dir}/404.html`).catch(() => null);
  return notFound ? { status: 404, bytes: notFound.bytes, type: MIME.html! } : null;
}

/**
 * Page ou fichier du site déployé. L'adresse vient de la config du dépôt ou des réglages : chaque saut est revalidé et la
 * connexion est figée sur l'adresse IP vérifiée (voir lib/security/pinned-fetch.ts) — jamais le réseau interne du CMS,
 * sauf en version locale de démonstration.
 */
/**
 * Page ou fichier du site déployé. L'aperçu reçoit les adresses sans « / » final (le CMS l'enlève) : un site qui ne
 * sert que « /fr/ » (sans rediriger « /fr ») répondrait 404 ; on réessaie alors avec le « / » final.
 */
async function fromUrl(base: string, path: string, search: string): Promise<Fetched | null> {
  const first = await fetchUrl(base, path, search);
  if (first?.status === 404 && path !== "/" && !path.endsWith("/") && !/\.[a-z0-9]{1,8}$/i.test(path)) {
    const retry = await fetchUrl(base, `${path}/`, search);
    if (retry && retry.status < 400) return retry;
  }
  return first;
}

async function fetchUrl(base: string, path: string, search: string): Promise<Fetched | null> {
  const origin = new URL(base).origin;
  let url = new URL(`${base}${path}${search}`);
  for (let hop = 0; hop < 4; hop++) {
    if (url.origin !== origin) return null;
    const response = await pinnedRequest(url, {
      allowPrivate: localReposAllowed(),
      timeoutMs: 15_000,
      maxBytes: MAX_REMOTE_BYTES,
      headers: { "user-agent": "TriainaCMS-Apercu/1.0" },
    });
    if (!response) return null;
    const location = response.headers.location;
    if (response.status >= 300 && response.status < 400 && location) {
      url = new URL(location, url);
      continue;
    }
    const type = response.headers["content-type"];
    return {
      status: response.status,
      bytes: response.bytes,
      type: (Array.isArray(type) ? type[0] : type) ?? MIME[extensionOf(url.pathname) ?? ""] ?? "application/octet-stream",
      directory: url.pathname.endsWith("/"),
    };
  }
  return null;
}

/** HTML brut d'une page du site (pour lire ses traductions), ou null. */
export async function readPreviewPage(opened: OpenedSite, path: string): Promise<string | null> {
  const base = previewBaseUrl(opened.access.site, opened.config);
  const fetched = opened.config.preview?.dir ? await fromRepo(opened, path) : base ? await fromUrl(base, path, "").catch(() => null) : null;
  return fetched && fetched.status === 200 && fetched.type.startsWith("text/html") ? new TextDecoder().decode(fetched.bytes) : null;
}

// ——— Réponse ———

/**
 * Origine publique de la requête (derrière le proxy Railway, request.url indique localhost) : l'hôte transmis par le
 * proxy, sinon celui de l'adresse demandée.
 */
function publicOriginOf(request: Request): string | null {
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host"))?.split(",")[0]?.trim();
  const url = new URL(request.url);
  if (!host) return url.origin;
  if (!/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return null;
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? url.protocol.replace(":", "");
  return `${proto === "https" ? "https" : "http"}://${host}`;
}

/**
 * En-têtes d'isolement. `connect` : seule adresse que les scripts du site peuvent interroger (fetch, XHR) — l'aperçu
 * de CE site sous son jeton (ex. index de la recherche du site) ; sans elle, aucune requête réseau.
 */
function securityHeaders(appOrigin: string, ownOrigin = false, connect: string | null = null): Record<string, string> {
  return {
    // Document isolé : scripts du site autorisés, ni formulaire, ni fenêtre, ni requête réseau hors de son aperçu.
    // Sur l'origine d'aperçu distincte du CMS, il garde son origine (styles et images partout) ;
    // sinon, origine opaque.
    "content-security-policy": [
      `sandbox allow-scripts${ownOrigin ? " allow-same-origin" : ""}`,
      "default-src * data: blob: 'unsafe-inline' 'unsafe-eval'",
      `connect-src ${connect ?? "'none'"}`,
      "form-action 'none'",
      "worker-src 'none'",
      `frame-ancestors ${appOrigin}`,
    ].join("; "),
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    "access-control-allow-origin": "*",
  };
}

function plainPage(message: string, bodyHtml: string) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${message}</title><style>body{font:15px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0;color:#475569;background:#f8fafc}</style></head><body><p>${message}</p>${bodyHtml}</body></html>`;
}

/** Réponse d'échec, toujours avec les en-têtes d'isolement. */
export function previewFailure(): Response {
  return new Response("Aperçu indisponible.", {
    status: 404,
    headers: { ...securityHeaders(new URL(env.appUrl).origin), "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}

async function actorFor(userId: string): Promise<Actor | null> {
  const [found] = await db.select({ id: user.id, email: user.email, name: user.name }).from(user).where(eq(user.id, userId)).limit(1);
  return found ?? null;
}

export async function previewResponse(request: Request, token: string): Promise<Response> {
  const appOrigin = new URL(env.appUrl).origin;
  const deny = previewFailure;

  const data = readPreviewToken(token);
  if (!data) return deny();
  const actor = await actorFor(data.user);
  if (!actor) return deny();
  let opened: OpenedSite;
  try {
    opened = await openSite(await requireSiteAccess(actor, data.site));
  } catch {
    return deny();
  }

  const url = new URL(request.url);
  const prefix = `/apercu/${token}`;
  const publicOrigin = publicOriginOf(request);
  const headers = securityHeaders(
    appOrigin,
    isPreviewHost(request.headers.get("host") ?? new URL(request.url).host),
    publicOrigin && /^[\w.-]+$/.test(token) ? `${publicOrigin}${prefix}/` : null,
  );
  let path = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : "/";
  try {
    path = decodeURI(path || "/");
  } catch {
    return deny();
  }
  if (path.includes("\0") || path.split("/").some((s) => s === "..")) return deny();

  const { config } = opened;
  const base = previewBaseUrl(opened.access.site, config);
  let fetched: Fetched | null = null;

  // Les médias viennent toujours du dépôt : un envoi tout juste fait s'affiche sans attendre la publication.
  const mediaPath = config.media ? mediaRepoPath(config, path) : null;
  if (mediaPath) {
    try {
      opened.store.match(mediaPath);
      const file = await opened.store.read(mediaPath);
      if (file) fetched = { status: 200, bytes: file.bytes, type: MIME[extensionOf(mediaPath) ?? ""] ?? "application/octet-stream", etag: file.sha };
    } catch {
      fetched = null;
    }
  }
  if (!fetched && config.preview?.dir) fetched = await fromRepo(opened, path);
  else if (!fetched && base) fetched = await fromUrl(base, path, url.search).catch(() => null);

  const origins = [base, config.site.url, config.site.preview_url, opened.access.site.url, opened.access.site.previewUrl]
    .filter((u): u is string => Boolean(u))
    .map((u) => {
      try {
        return new URL(u).origin;
      } catch {
        return null;
      }
    })
    .filter((u): u is string => Boolean(u));
  const ctx: RewriteContext = { prefix, origins: [...new Set(origins)] };

  const script = (status: number, unreachable?: { address: string; code: number; source: "config" | "settings" }) =>
    `<script>window.__TRIAINA_PREVIEW__=${JSON.stringify({ origin: appOrigin, prefix, origins: ctx.origins, status, unreachable }).replace(/</g, "\\u003c")}</script><script>${bridgeSource()}</script>`;

  // Chargement de la page elle-même (pas d'une image ou d'un style) depuis le site déployé : s'il ne répond pas,
  // ou répond autre chose qu'une page (ex. Railway « Application not found » en JSON), on le dit clairement à
  // l'éditeur au lieu de le laisser attendre.
  const isDocument = ["document", "iframe"].includes(request.headers.get("sec-fetch-dest") ?? "") || (request.headers.get("accept") ?? "").includes("text/html");
  const fromSite = !mediaPath && !config.preview?.dir && Boolean(base);
  if (isDocument && fromSite && (!fetched || (!fetched.type.startsWith("text/html") && fetched.status >= 400) || fetched.status >= 500)) {
    const address = `${base}${path === "/" ? "/" : path}`;
    const source = config.preview?.url ? "config" : siteAddresses(config, opened.access.site).previewSource;
    const html = plainPage(`Le site ne répond pas : ${address.replace(/[<>&"]/g, "")}`, script(502, { address, code: fetched?.status ?? 0, source }));
    return new Response(html, { status: 502, headers: { ...headers, "content-type": MIME.html!, "cache-control": "no-store" } });
  }

  if (!fetched) {
    const html = plainPage(`Page introuvable dans le site : ${path.replace(/[<>&"]/g, "")}`, script(404));
    return new Response(html, { status: 404, headers: { ...headers, "content-type": MIME.html!, "cache-control": "no-store" } });
  }

  if (fetched.etag && request.headers.get("if-none-match") === `"${fetched.etag}"`) {
    return new Response(null, { status: 304, headers });
  }


  if (fetched.type.startsWith("text/html")) {
    const pagePath = fetched.directory && !path.endsWith("/") ? `${path}/` : path;
    const html = rewriteHtml(new TextDecoder().decode(fetched.bytes), {
      ...ctx,
      headHtml: `<base href="${prefix}${encodeURI(pagePath)}"><meta name="referrer" content="no-referrer">`,
      bodyHtml: script(fetched.status),
    });
    return new Response(html, { status: fetched.status, headers: { ...headers, "content-type": MIME.html!, "cache-control": "no-store" } });
  }

  const body = fetched.type.startsWith("text/css") ? new TextEncoder().encode(rewriteCss(new TextDecoder().decode(fetched.bytes), ctx)) : fetched.bytes;
  return new Response(Buffer.from(body), {
    status: fetched.status,
    headers: {
      ...headers,
      "content-type": fetched.type,
      "cache-control": "private, max-age=600",
      ...(fetched.etag ? { etag: `"${fetched.etag}"` } : {}),
    },
  });
}
