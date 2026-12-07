"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActor, requestIp } from "../session";
import { toActionError, type ActionResult } from "../errors";
import { changeMemberRole, inviteMember, memberLink, removeMember } from "../services/members";

const site = z.string().regex(/^[a-z0-9-]{1,80}$/);

export async function inviteMemberAction(
  siteSlug: string,
  input: { email: string; name?: string; role: "editor" | "viewer"; password?: string },
): Promise<ActionResult<{ inviteUrl: string | null; passwordSet: boolean }>> {
  try {
    const actor = await requireActor();
    const { inviteUrl, passwordSet } = await inviteMember(actor, site.parse(siteSlug), input, await requestIp());
    revalidatePath(`/sites/${siteSlug}/membres`);
    return { ok: true, data: { inviteUrl, passwordSet } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function memberLinkAction(siteSlug: string, input: { userId: string }): Promise<ActionResult<{ inviteUrl: string }>> {
  try {
    const actor = await requireActor();
    const data = await memberLink(actor, site.parse(siteSlug), input, await requestIp());
    revalidatePath(`/sites/${siteSlug}/membres`);
    return { ok: true, data };
  } catch (error) {
    return toActionError(error);
  }
}

export async function changeMemberRoleAction(siteSlug: string, input: { userId: string; role: "editor" | "viewer" }): Promise<ActionResult> {
  try {
    const actor = await requireActor();
    await changeMemberRole(actor, site.parse(siteSlug), input, await requestIp());
    revalidatePath(`/sites/${siteSlug}/membres`);
    return { ok: true };
  } catch (error) {
    return toActionError(error);
  }
}

export async function removeMemberAction(siteSlug: string, input: { userId: string }): Promise<ActionResult> {
  try {
    const actor = await requireActor();
    await removeMember(actor, site.parse(siteSlug), input, await requestIp());
    revalidatePath(`/sites/${siteSlug}/membres`);
    return { ok: true };
  } catch (error) {
    return toActionError(error);
  }
}
