"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActor, requestIp } from "../session";
import { toActionError, type ActionResult } from "../errors";
import {
  connectSite,
  createInstallState,
  createTestBranch,
  prepareAppManifest,
  listBranches,
  listRepositories,
  migratePagesCms,
  validateLocalRepository,
  validateRepository,
  type RepoValidation,
} from "../services/connect";
import { installUrl } from "@/lib/github/client";

export async function installUrlAction(organizationId: string): Promise<ActionResult<{ url: string | null }>> {
  try {
    const actor = await requireActor();
    const state = await createInstallState(actor, z.string().parse(organizationId));
    return { ok: true, data: { url: await installUrl(state) } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function listRepositoriesAction(installationId: number): Promise<ActionResult<Awaited<ReturnType<typeof listRepositories>>>> {
  try {
    const actor = await requireActor();
    return { ok: true, data: await listRepositories(actor, z.number().int().positive().parse(installationId)) };
  } catch (error) {
    return toActionError(error);
  }
}

export async function listBranchesAction(input: { installationId: number; owner: string; repo: string }): Promise<ActionResult<string[]>> {
  try {
    const actor = await requireActor();
    return { ok: true, data: await listBranches(actor, input) };
  } catch (error) {
    return toActionError(error);
  }
}

export async function validateRepositoryAction(
  input: { kind: "github"; installationId: number; owner: string; repo: string; branch: string } | { kind: "local"; path: string; branch: string },
): Promise<ActionResult<RepoValidation>> {
  try {
    const actor = await requireActor();
    const data = input.kind === "github" ? await validateRepository(actor, input) : await validateLocalRepository(actor, input);
    return { ok: true, data };
  } catch (error) {
    return toActionError(error);
  }
}

export async function connectSiteAction(input: unknown): Promise<ActionResult<{ slug: string }>> {
  try {
    const actor = await requireActor();
    const result = await connectSite(actor, input, await requestIp());
    revalidatePath("/", "layout");
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function migratePagesCmsAction(input: unknown): Promise<ActionResult<{ notes: string[] }>> {
  try {
    const actor = await requireActor();
    return { ok: true, data: await migratePagesCms(actor, input, await requestIp()) };
  } catch (error) {
    return toActionError(error);
  }
}

export async function prepareAppManifestAction(input: { owner: string; kind: "organization" | "user"; name: string }): Promise<ActionResult<{ action: string; manifest: string }>> {
  try {
    const actor = await requireActor();
    return { ok: true, data: await prepareAppManifest(actor, input) };
  } catch (error) {
    return toActionError(error);
  }
}

export async function createTestBranchAction(input: { installationId: number; owner: string; repo: string; from: string; name: string }): Promise<ActionResult<{ name: string }>> {
  try {
    const actor = await requireActor();
    return { ok: true, data: await createTestBranch(actor, input) };
  } catch (error) {
    return toActionError(error);
  }
}
