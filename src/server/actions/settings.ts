"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireActor, requestIp } from "../session";
import { toActionError, type ActionResult } from "../errors";
import { archiveSite, changeSiteBranch, deleteSite, refreshSite, saveConfig, siteBranches, updateAssistantModel, updateSiteSettings } from "../services/settings";

const site = z.string().regex(/^[a-z0-9-]{1,80}$/);

export async function updateSiteSettingsAction(siteSlug: string, input: Record<string, string>): Promise<ActionResult> {
  try {
    const actor = await requireActor();
    await updateSiteSettings(actor, site.parse(siteSlug), input, await requestIp());
    revalidatePath(`/sites/${siteSlug}`, "layout");
    revalidatePath("/");
    return { ok: true };
  } catch (error) {
    return toActionError(error);
  }
}

export async function updateAssistantModelAction(siteSlug: string, model: string): Promise<ActionResult> {
  try {
    const actor = await requireActor();
    await updateAssistantModel(actor, site.parse(siteSlug), model, await requestIp());
    revalidatePath(`/sites/${siteSlug}/reglages`);
    return { ok: true };
  } catch (error) {
    return toActionError(error);
  }
}

export async function saveConfigAction(siteSlug: string, input: { text: string; baseSha: string | null }): Promise<ActionResult<{ sha: string }>> {
  try {
    const actor = await requireActor();
    const parsed = z.object({ text: z.string(), baseSha: z.string().regex(/^[0-9a-f]{40}$/).nullable() }).parse(input);
    const result = await saveConfig(actor, site.parse(siteSlug), parsed, await requestIp());
    revalidatePath(`/sites/${siteSlug}`, "layout");
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function archiveSiteAction(siteSlug: string): Promise<ActionResult> {
  try {
    const actor = await requireActor();
    await archiveSite(actor, site.parse(siteSlug), await requestIp());
  } catch (error) {
    return toActionError(error);
  }
  revalidatePath("/");
  redirect("/");
}

export async function deleteSiteAction(siteSlug: string, confirmName: string): Promise<ActionResult> {
  try {
    const actor = await requireActor();
    await deleteSite(actor, site.parse(siteSlug), z.string().max(200).parse(confirmName), await requestIp());
    revalidatePath("/");
    return { ok: true };
  } catch (error) {
    return toActionError(error);
  }
}

export async function refreshSiteAction(siteSlug: string): Promise<ActionResult<Awaited<ReturnType<typeof refreshSite>>>> {
  try {
    const actor = await requireActor();
    const data = await refreshSite(actor, site.parse(siteSlug));
    revalidatePath(`/sites/${siteSlug}`, "layout");
    revalidatePath("/");
    return { ok: true, data };
  } catch (error) {
    return toActionError(error);
  }
}

export async function siteBranchesAction(siteSlug: string): Promise<ActionResult<{ branches: string[]; current: string }>> {
  try {
    const actor = await requireActor();
    return { ok: true, data: await siteBranches(actor, site.parse(siteSlug)) };
  } catch (error) {
    return toActionError(error);
  }
}

export async function changeBranchAction(siteSlug: string, branch: string): Promise<ActionResult<{ branch: string }>> {
  try {
    const actor = await requireActor();
    const data = await changeSiteBranch(actor, site.parse(siteSlug), z.string().min(1).max(200).parse(branch), await requestIp());
    revalidatePath(`/sites/${siteSlug}`, "layout");
    revalidatePath("/");
    return { ok: true, data };
  } catch (error) {
    return toActionError(error);
  }
}
