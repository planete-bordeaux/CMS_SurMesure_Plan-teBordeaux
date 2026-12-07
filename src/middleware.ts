import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { isPreviewHost, previewOrigin } from "@/lib/preview/origin";

/**
 * - Politique de sécurité du contenu (CSP) avec nonce, à chaque requête.
 * - Redirection vers /connexion si aucune session (vérification « optimiste » :
 *   le contrôle réel est fait côté serveur, sur chaque page et chaque action).
 */

const PUBLIC_PATHS = [/^\/api\/sante$/, /^\/connexion(\/|$)/, /^\/invitation\/[A-Za-z0-9_-]{43}$/, /^\/api\/auth\//, /^\/api\/dev\//, /^\/api\/github\/(setup|manifest)/, /^\/design$/];

function contentSecurityPolicy(nonce: string) {
  const dev = process.env.NODE_ENV !== "production";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data: https:",
    "font-src 'self' data:",
    `connect-src 'self'${dev ? " ws: http://localhost:*" : ""}`,
    "worker-src 'self' blob:",
    // Aperçu visuel : pages du site servies par le CMS sous /apercu (origine d'aperçu dédiée si possible).
    `frame-src 'self' ${previewOrigin()}`,
    "frame-ancestors 'none'",
    // Le formulaire de création de la GitHub App est envoyé vers github.com.
    "form-action 'self' https://github.com",
    "base-uri 'self'",
    "object-src 'none'",
    ...(!dev && process.env.APP_URL?.startsWith("https://") ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

/** Mot de passe de pré-production (comparaison à temps constant). */
function preprodAuthorized(request: NextRequest, password: string) {
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Basic ")) return false;
  let given = "";
  try {
    const decoded = atob(header.slice(6));
    given = decoded.slice(decoded.indexOf(":") + 1);
  } catch {
    return false;
  }
  let diff = given.length ^ password.length;
  for (let i = 0; i < Math.max(given.length, password.length); i++) diff |= (given.charCodeAt(i) || 0) ^ (password.charCodeAt(i) || 0);
  return diff === 0;
}

export function middleware(request: NextRequest) {
  // Sur l'origine d'aperçu (ex. 127.0.0.1 en local), seul /apercu répond : ni pages, ni API, ni connexion.
  if (isPreviewHost(request.headers.get("host"))) return new NextResponse("Introuvable.", { status: 404 });

  // Pré-production : tout le CMS derrière un mot de passe unique, demandé par le navigateur
  // (sauf le contrôle de santé ; /apercu a son propre jeton).
  const preprodPassword = process.env.PREPROD_PASSWORD?.trim();
  if (preprodPassword && request.nextUrl.pathname !== "/api/sante" && !preprodAuthorized(request, preprodPassword)) {
    return new NextResponse("Accès réservé : pré-production du CMS Planète Bordeaux × Triaina.", {
      status: 401,
      headers: { "www-authenticate": 'Basic realm="CMS Planete Bordeaux - preproduction", charset="UTF-8"' },
    });
  }

  const nonce = btoa(crypto.randomUUID());
  const csp = contentSecurityPolicy(nonce);
  const { pathname, search } = request.nextUrl;

  const isPublic = PUBLIC_PATHS.some((re) => re.test(pathname));
  if (!isPublic && !getSessionCookie(request, { cookiePrefix: "triaina" })) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Non connecté." }, { status: 401 });
    // Adresse publique (derrière un proxy, l'URL de la requête peut être l'adresse interne du serveur).
    const url = new URL("/connexion", process.env.APP_URL || request.nextUrl.origin);
    url.search = pathname !== "/" ? `?suite=${encodeURIComponent(pathname + search)}` : "";
    return NextResponse.redirect(url);
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("content-security-policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("content-security-policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      // /apercu et son script ont leurs propres en-têtes (document isolé, jeton signé, sans cookie).
      source: "/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon|manifest.webmanifest|apercu/|triaina-preview.js).*)",
      missing: [{ type: "header", key: "next-router-prefetch" }],
    },
  ],
};
