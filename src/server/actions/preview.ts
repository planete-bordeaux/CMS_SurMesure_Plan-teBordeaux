"use server";

import { z } from "zod";
import { requireActor } from "../session";
import { toActionError, type ActionResult } from "../errors";
import { resolvePreviewLink } from "../services/preview-links";
import { renewPreviewToken } from "../services/preview";

/** Lien cliqué dans l'aperçu visuel → écran d'édition de la page correspondante (ou null). */
export async function resolvePreviewLinkAction(site: string, path: string): Promise<ActionResult<string | null>> {
  try {
    const actor = await requireActor();
    const input = z.object({ site: z.string().regex(/^[a-z0-9-]{1,80}$/), path: z.string().startsWith("/").max(2000) }).parse({ site, path });
    return { ok: true, data: await resolvePreviewLink(actor, input.site, input.path) };
  } catch (error) {
    return toActionError(error);
  }
}

/** Jeton d'aperçu renouvelé avant son expiration (écran d'édition resté ouvert). */
export async function renewPreviewTokenAction(site: string): Promise<ActionResult<{ prefix: string; expiresAt: number }>> {
  try {
    const actor = await requireActor();
    return { ok: true, data: await renewPreviewToken(actor, z.string().regex(/^[a-z0-9-]{1,80}$/).parse(site)) };
  } catch (error) {
    return toActionError(error);
  }
}
