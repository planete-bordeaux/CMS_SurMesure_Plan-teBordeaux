import { NextResponse } from "next/server";
import { getActor } from "@/server/session";
import { searchIndex } from "@/server/services/search";

export async function GET(_request: Request, { params }: { params: Promise<{ site: string }> }) {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Non connecté." }, { status: 401 });
  try {
    const { site } = await params;
    return NextResponse.json(await searchIndex(actor, site), { headers: { "cache-control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Introuvable." }, { status: 404 });
  }
}
