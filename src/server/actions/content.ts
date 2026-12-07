"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActor, requestIp } from "../session";
import { toActionError, type ActionResult } from "../errors";
import { createEntry, deleteEntry, getDocument, promoteDocument, saveDocument, type DocumentPayload, type PromoteResult, type SaveResult } from "../services/content";

/**
 * Actions serveur des contenus. Entrées validées ici (forme), droits vérifiés
 * dans les services (fond). Aucune confiance accordée au client.
 */

const siteSlug = z.string().regex(/^[a-z0-9-]{1,80}$/);
const repoPath = z.string().min(1).max(500);
const sha = z.string().regex(/^[0-9a-f]{40}$/).nullable();
const values = z.record(z.string(), z.unknown()).refine((v) => JSON.stringify(v).length < 2_000_000, "Contenu trop volumineux.");

export async function saveDocumentAction(
  site: string,
  input: { path: string; baseSha: string | null; values: Record<string, unknown>; resolution?: boolean },
): Promise<ActionResult<SaveResult>> {
  try {
    const actor = await requireActor();
    const parsed = z.object({ path: repoPath, baseSha: sha, values, resolution: z.boolean().optional() }).parse(input);
    const result = await saveDocument(
      actor,
      siteSlug.parse(site),
      { path: parsed.path, baseSha: parsed.baseSha, values: parsed.values, action: parsed.resolution ? "Résolution de conflit" : "Mise à jour" },
      await requestIp(),
    );
    if (result.status === "saved") revalidatePath(`/sites/${site}`, "layout");
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function reloadDocumentAction(site: string, path: string): Promise<ActionResult<DocumentPayload>> {
  try {
    const actor = await requireActor();
    return { ok: true, data: await getDocument(actor, siteSlug.parse(site), repoPath.parse(path)) };
  } catch (error) {
    return toActionError(error);
  }
}

export async function createEntryAction(
  site: string,
  input: { entryName: string; locale?: string; title: string },
): Promise<ActionResult<{ path: string }>> {
  try {
    const actor = await requireActor();
    const parsed = z
      .object({ entryName: z.string().min(1).max(80), locale: z.string().max(10).optional(), title: z.string().trim().min(1, "Donnez un nom.").max(120) })
      .parse(input);
    const result = await createEntry(actor, siteSlug.parse(site), parsed, await requestIp());
    revalidatePath(`/sites/${site}`, "layout");
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteEntryAction(site: string, input: { path: string; baseSha: string }): Promise<ActionResult> {
  try {
    const actor = await requireActor();
    const parsed = z.object({ path: repoPath, baseSha: z.string().regex(/^[0-9a-f]{40}$/) }).parse(input);
    await deleteEntry(actor, siteSlug.parse(site), parsed, await requestIp());
    revalidatePath(`/sites/${site}`, "layout");
    return { ok: true };
  } catch (error) {
    return toActionError(error);
  }
}

export async function promoteDocumentAction(
  site: string,
  input: { path: string; index: number; action: "add" | "remove" },
): Promise<ActionResult<PromoteResult>> {
  try {
    const actor = await requireActor();
    const parsed = z.object({ path: repoPath, index: z.number().int().min(0).max(50), action: z.enum(["add", "remove"]) }).parse(input);
    const result = await promoteDocument(actor, siteSlug.parse(site), parsed, await requestIp());
    if (result.commitSha) revalidatePath(`/sites/${site}`, "layout");
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}
