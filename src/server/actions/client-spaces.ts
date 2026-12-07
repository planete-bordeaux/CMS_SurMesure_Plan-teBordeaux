"use server";

import { revalidatePath } from "next/cache";
import { requireActor, requestIp } from "../session";
import { toActionError, type ActionResult } from "../errors";
import { clientSpaceLink, createClientSpace } from "../services/client-spaces";

export async function createClientSpaceAction(input: { name: string; email: string; personName?: string }): Promise<ActionResult<{ inviteUrl: string | null }>> {
  try {
    const actor = await requireActor();
    const { inviteUrl } = await createClientSpace(actor, input, await requestIp());
    revalidatePath("/");
    return { ok: true, data: { inviteUrl } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function clientSpaceLinkAction(input: { organizationId: string; userId: string }): Promise<ActionResult<{ inviteUrl: string }>> {
  try {
    const actor = await requireActor();
    return { ok: true, data: await clientSpaceLink(actor, input, await requestIp()) };
  } catch (error) {
    return toActionError(error);
  }
}
