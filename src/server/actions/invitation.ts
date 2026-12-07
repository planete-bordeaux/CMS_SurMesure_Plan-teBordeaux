"use server";

import { z } from "zod";
import { db } from "@/lib/db/client";
import { auditLog } from "@/lib/db/schema";
import { acceptInvitation, InvitationError } from "@/lib/auth/accounts";
import { env } from "@/lib/env";
import { requestIp } from "../session";
import type { ActionResult } from "../errors";

const input = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  name: z.string().trim().max(80).optional(),
  password: z.string().min(1).max(256),
});

/**
 * Activation d'un compte invité (page publique /invitation/<jeton>) : le jeton à usage unique est la seule preuve
 * demandée ; il est consommé ici. La personne se connecte ensuite avec son adresse et le mot de passe choisi.
 */
export async function acceptInvitationAction(raw: { token: string; name?: string; password: string }): Promise<ActionResult<{ email: string }>> {
  if (env.authMode !== "password") return { ok: false, error: "Les invitations par lien d'activation ne sont pas utilisées sur ce CMS." };
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Ce lien est invalide." };
  try {
    const { userId, email } = await acceptInvitation(db, parsed.data.token, parsed.data);
    await db.insert(auditLog).values({ action: "member.accept", actorId: userId, actorLabel: email, target: email, ip: await requestIp() });
    return { ok: true, data: { email } };
  } catch (error) {
    if (error instanceof InvitationError) return { ok: false, error: error.message };
    console.error("Activation de compte impossible", error);
    return { ok: false, error: "Activation impossible pour le moment. Réessayez dans un instant." };
  }
}
