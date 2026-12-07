"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActor, requestIp } from "../session";
import { toActionError, type ActionResult } from "../errors";
import { deleteMedia, listMedia, mediaUsage, mediaUsageCounts, uploadMedia, type MediaUsage } from "../services/media";

const site = z.string().regex(/^[a-z0-9-]{1,80}$/);

export async function listMediaAction(siteSlug: string): Promise<ActionResult<Awaited<ReturnType<typeof listMedia>>>> {
  try {
    const actor = await requireActor();
    return { ok: true, data: await listMedia(actor, site.parse(siteSlug), { withUsage: false }) };
  } catch (error) {
    return toActionError(error);
  }
}

export async function mediaUsageCountsAction(siteSlug: string): Promise<ActionResult<Record<string, number>>> {
  try {
    const actor = await requireActor();
    return { ok: true, data: await mediaUsageCounts(actor, site.parse(siteSlug)) };
  } catch (error) {
    return toActionError(error);
  }
}

export async function mediaUsageAction(siteSlug: string, path: string): Promise<ActionResult<MediaUsage[]>> {
  try {
    const actor = await requireActor();
    return { ok: true, data: await mediaUsage(actor, site.parse(siteSlug), z.string().max(500).parse(path)) };
  } catch (error) {
    return toActionError(error);
  }
}

/** Envoi (FormData : un ou plusieurs champs « files »). */
export async function uploadMediaAction(siteSlug: string, form: FormData): Promise<ActionResult<Awaited<ReturnType<typeof uploadMedia>>>> {
  try {
    const actor = await requireActor();
    const files = form.getAll("files").filter((f): f is File => f instanceof File);
    const payload = await Promise.all(files.map(async (file) => ({ name: file.name.slice(0, 200), bytes: new Uint8Array(await file.arrayBuffer()) })));
    const result = await uploadMedia(actor, site.parse(siteSlug), payload, await requestIp());
    revalidatePath(`/sites/${siteSlug}`, "layout");
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteMediaAction(siteSlug: string, input: { path: string; sha: string }): Promise<ActionResult> {
  try {
    const actor = await requireActor();
    const parsed = z.object({ path: z.string().max(500), sha: z.string().regex(/^[0-9a-f]{40}$/) }).parse(input);
    await deleteMedia(actor, site.parse(siteSlug), parsed, await requestIp());
    revalidatePath(`/sites/${siteSlug}`, "layout");
    return { ok: true };
  } catch (error) {
    return toActionError(error);
  }
}
