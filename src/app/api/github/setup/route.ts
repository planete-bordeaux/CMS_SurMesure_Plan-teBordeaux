import { NextResponse } from "next/server";
import { getActor } from "@/server/session";
import { env } from "@/lib/env";
import { completeInstallation } from "@/server/services/connect";

/** Retour de GitHub après l'installation de l'application sur un compte. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  // Retour vers l'adresse publique : derrière Railway, request.url est l'adresse interne (localhost:8080).
  const site = env.appUrl;
  const actor = await getActor();
  if (!actor) {
    return NextResponse.redirect(new URL(`/connexion?suite=${encodeURIComponent(url.pathname + url.search)}`, site));
  }
  const installationId = Number(url.searchParams.get("installation_id"));
  const state = url.searchParams.get("state") ?? "";
  try {
    if (!Number.isInteger(installationId) || installationId <= 0) throw new Error("installation_id manquant");
    await completeInstallation(actor, installationId, state);
    return NextResponse.redirect(new URL(`/sites/nouveau?installation=${installationId}`, site));
  } catch (error) {
    console.error("Installation GitHub", error);
    return NextResponse.redirect(new URL("/sites/nouveau?erreur=installation", site));
  }
}
