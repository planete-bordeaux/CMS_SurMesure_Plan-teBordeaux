"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/lib/auth/auth";
import { demoLoginEnabled, isLocalHost, preprodActive } from "@/lib/auth/demo";
import { env } from "@/lib/env";

const schema = z.object({
  email: z.email("Adresse e-mail invalide.").transform((v) => v.trim().toLowerCase()),
  next: z.string().optional(),
});

/** Chemin interne sûr pour la redirection après connexion (jamais d'URL externe). */
function safeNext(next?: string) {
  return next && /^\/(?!\/)[\w\-./?=&%]*$/.test(next) && !next.startsWith("/connexion") ? next : "/";
}

export type MagicLinkState = { ok: boolean; error?: string; email?: string };

export async function requestMagicLink(_prev: MagicLinkState, form: FormData): Promise<MagicLinkState> {
  if (env.authMode === "password") return { ok: false, error: "Connexion par lien désactivée." };
  const parsed = schema.safeParse({ email: form.get("email"), next: form.get("next") ?? undefined });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Adresse e-mail invalide." };

  try {
    await auth.api.signInMagicLink({
      body: {
        email: parsed.data.email,
        callbackURL: safeNext(parsed.data.next),
        errorCallbackURL: "/connexion?erreur=lien",
      },
      headers: await headers(),
    });
  } catch (error) {
    const status = (error as { statusCode?: number; status?: number }).statusCode ?? (error as { status?: number }).status;
    if (status === 429) return { ok: false, error: "Trop de demandes. Patientez une minute avant de réessayer." };
    console.error(error);
    return { ok: false, error: "Impossible d'envoyer le lien pour le moment. Réessayez dans un instant." };
  }
  // Réponse identique que le compte existe ou non.
  return { ok: true, email: parsed.data.email };
}

/** Accès démo (version locale) : un clic sur un compte de démonstration ouvre une session. */
export async function demoSignIn(form: FormData) {
  const requestHeaders = await headers();
  const host = requestHeaders.get("host");
  // Deuxième verrou : par l'adresse exacte du CMS, et depuis cette machine (sauf pré-production protégée).
  if (!demoLoginEnabled() || host !== new URL(env.appUrl).host || !(isLocalHost(host) || preprodActive())) redirect("/connexion");
  const email = z.email().safeParse(String(form.get("email") ?? "").trim().toLowerCase());
  if (!email.success) redirect("/connexion");
  try {
    await auth.api.demoSignIn({ body: { email: email.data }, headers: requestHeaders });
  } catch {
    redirect("/connexion?erreur=demo");
  }
  redirect(safeNext(form.get("next")?.toString()));
}

export async function signOut() {
  await auth.api.signOut({ headers: await headers() });
  redirect("/connexion");
}
