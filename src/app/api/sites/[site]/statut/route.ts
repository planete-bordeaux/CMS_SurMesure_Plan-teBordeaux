import { NextResponse } from "next/server";
import { getActor } from "@/server/session";
import { siteDeployStatus } from "@/server/services/sites";

/** Statut de publication d'un commit (interrogé toutes les quelques secondes tant qu'il est « en cours »). */
export async function GET(request: Request, { params }: { params: Promise<{ site: string }> }) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Non connecté." }, { status: 401 });
  try {
    const { site } = await params;
    const sha = new URL(request.url).searchParams.get("sha") ?? undefined;
    return NextResponse.json(await siteDeployStatus(actor, site, sha), { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Introuvable." }, { status: 404 });
  }
}
