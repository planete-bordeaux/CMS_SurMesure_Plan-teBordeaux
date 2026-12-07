import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/auth";
import { env } from "@/lib/env";
import { db } from "@/lib/db/client";
import { mayOpenSession } from "@/lib/auth/accounts";
import type { Actor } from "./access";

/** Personne connectée pour la requête en cours (mémorisée le temps de la requête). */
export const getActor = cache(async (): Promise<Actor | null> => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  // Liste autorisée (agence) ou compte client qui a encore accès à un site : toute autre session (compte ancien,
  // démo, client retiré de tous ses sites) n'ouvre rien.
  if (!(await mayOpenSession(db, env.allowedEmails, session.user.email))) return null;
  return { id: session.user.id, email: session.user.email, name: session.user.name };
});

/** Exige une session ; sinon, retour à l'écran de connexion. */
export async function requireActor(): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect("/connexion");
  return actor;
}

/** Adresse IP de la requête (journal d'audit). */
export async function requestIp(): Promise<string | null> {
  const h = await headers();
  return h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip");
}
