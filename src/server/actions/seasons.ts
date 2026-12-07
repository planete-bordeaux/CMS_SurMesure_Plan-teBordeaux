"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActor, requestIp } from "../session";
import { toActionError, type ActionResult } from "../errors";
import { createCalendarFile, saveCalendar, type SaveCalendarResult } from "../services/seasons";

/** Actions serveur du module Saisons : forme validée ici, droits vérifiés dans le service. */

const siteSlug = z.string().regex(/^[a-z0-9-]{1,80}$/);

export async function saveCalendarAction(site: string, input: unknown): Promise<ActionResult<SaveCalendarResult>> {
  try {
    const actor = await requireActor();
    const slug = siteSlug.parse(site);
    const result = await saveCalendar(actor, slug, input, await requestIp());
    if (result.status === "saved") revalidatePath(`/sites/${slug}`, "layout");
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function createCalendarAction(site: string): Promise<ActionResult<{ sha: string }>> {
  try {
    const actor = await requireActor();
    const slug = siteSlug.parse(site);
    const result = await createCalendarFile(actor, slug, await requestIp());
    revalidatePath(`/sites/${slug}`, "layout");
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}
