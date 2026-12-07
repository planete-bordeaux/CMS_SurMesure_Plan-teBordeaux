"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { CommitSummary } from "@/lib/store/types";
import { requireActor, requestIp } from "../session";
import { toActionError, type ActionResult } from "../errors";
import { fileHistory, restoreVersion, siteHistory } from "../services/history";

const site = z.string().regex(/^[a-z0-9-]{1,80}$/);
const sha = z.string().regex(/^[0-9a-f]{40}$/);
const path = z.string().min(1).max(500);

export async function fileHistoryAction(siteSlug: string, filePath: string): Promise<ActionResult<CommitSummary[]>> {
  try {
    const actor = await requireActor();
    return { ok: true, data: await fileHistory(actor, site.parse(siteSlug), path.parse(filePath)) };
  } catch (error) {
    return toActionError(error);
  }
}

export async function moreHistoryAction(siteSlug: string, skip: number) {
  try {
    const actor = await requireActor();
    return { ok: true as const, data: await siteHistory(actor, site.parse(siteSlug), { skip: z.number().int().min(0).max(100_000).parse(skip) }) };
  } catch (error) {
    return toActionError(error);
  }
}

export async function restoreVersionAction(siteSlug: string, input: { sha: string; path: string }): Promise<ActionResult<{ commitSha: string; href: string }>> {
  try {
    const actor = await requireActor();
    const parsed = z.object({ sha, path }).parse(input);
    const result = await restoreVersion(actor, site.parse(siteSlug), parsed, await requestIp());
    revalidatePath(`/sites/${siteSlug}`, "layout");
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}
