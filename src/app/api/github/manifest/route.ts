import { NextResponse } from "next/server";
import { getActor } from "@/server/session";
import { env } from "@/lib/env";
import { completeAppManifest } from "@/server/services/connect";

/** Retour de GitHub après la création de la GitHub App (flux « manifest »). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  // Retour vers l'adresse publique : derrière Railway, request.url est l'adresse interne (localhost:8080).
  const site = env.appUrl;
  const actor = await getActor();
  if (!actor) return NextResponse.redirect(new URL(`/connexion?suite=${encodeURIComponent(url.pathname + url.search)}`, site));
  try {
    await completeAppManifest(actor, url.searchParams.get("code") ?? "", url.searchParams.get("state") ?? "");
    return NextResponse.redirect(new URL("/sites/nouveau?github=creee", site));
  } catch (error) {
    console.error("Création de la GitHub App", error);
    return NextResponse.redirect(new URL("/sites/nouveau?erreur=creation", site));
  }
}
