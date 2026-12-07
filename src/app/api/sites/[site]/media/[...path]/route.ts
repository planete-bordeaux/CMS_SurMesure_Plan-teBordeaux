import { NextResponse } from "next/server";
import { extensionOf } from "@/lib/config/paths";
import { MIME_BY_EXTENSION } from "@/lib/media-url";
import { requireSiteAccess } from "@/server/access";
import { getActor } from "@/server/session";
import { openSite } from "@/server/site-store";

/**
 * Proxy des médias d'un site : l'accès est vérifié à chaque requête et les
 * fichiers des dépôts privés ne sont jamais exposés par une URL GitHub.
 */
export async function GET(request: Request, { params }: { params: Promise<{ site: string; path: string[] }> }) {
  const { site, path } = await params;
  const actor = await getActor();
  if (!actor) return new NextResponse(null, { status: 401 });

  try {
    const access = await requireSiteAccess(actor, site);
    const opened = await openSite(access);
    const repoPath = path.map(decodeURIComponent).join("/");
    const match = opened.store.match(repoPath);
    if (match.kind !== "media") return new NextResponse(null, { status: 404 });

    const etag = request.headers.get("if-none-match");
    const file = await opened.store.read(repoPath);
    if (!file) return new NextResponse(null, { status: 404 });
    if (etag === `"${file.sha}"`) return new NextResponse(null, { status: 304 });

    const ext = extensionOf(repoPath) ?? "";
    const versioned = new URL(request.url).searchParams.has("v");
    return new NextResponse(Buffer.from(file.bytes), {
      headers: {
        "content-type": MIME_BY_EXTENSION[ext] ?? "application/octet-stream",
        "content-length": String(file.bytes.byteLength),
        etag: `"${file.sha}"`,
        "cache-control": versioned ? "private, max-age=31536000, immutable" : "private, max-age=30",
        "x-content-type-options": "nosniff",
        // Un SVG ouvert directement ne peut exécuter aucun script.
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
        "content-disposition": ext === "pdf" ? "inline" : "inline",
      },
    });
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}
