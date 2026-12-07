import { existsSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";

import { createRepo, setupTestEnv } from "./helpers";
import type { Actor } from "@/server/access";
import type * as AccessModule from "@/server/access";
import type * as SettingsModule from "@/server/services/settings";
import type * as DbModule from "@/lib/db/client";
import type * as SchemaModule from "@/lib/db/schema";

/** Suppression d'un site du CMS : droits, confirmation par le nom, dépôt Git intact, autres sites intacts. */

let actors: Record<"owner" | "editorA" | "editorB", Actor>;
let repos: { a: ReturnType<typeof createRepo>; b: ReturnType<typeof createRepo> };
let access: typeof AccessModule;
let settings: typeof SettingsModule;
let db: typeof DbModule.db;
let schema: typeof SchemaModule;

beforeAll(async () => {
  const { dir } = await setupTestEnv();
  repos = { a: createRepo(dir, "site-a"), b: createRepo(dir, "site-b") };
  access = await import("@/server/access");
  settings = await import("@/server/services/settings");
  ({ db } = await import("@/lib/db/client"));
  schema = await import("@/lib/db/schema");

  const mk = async (email: string, name: string): Promise<Actor> => {
    const id = crypto.randomUUID();
    await db.insert(schema.user).values({ id, email, name, emailVerified: true });
    return { id, email, name };
  };
  actors = { owner: await mk("owner@triaina.fr", "Owner"), editorA: await mk("a@client-a.fr", "Éditrice A"), editorB: await mk("b@client-b.fr", "Éditeur B") };
  const [org] = await db.insert(schema.organization).values({ name: "Triaina", slug: "triaina" }).returning();
  await db.insert(schema.organizationMember).values({ organizationId: org!.id, userId: actors.owner.id, role: "owner" });
  const site = async (slug: string, name: string, localPath: string) =>
    (await db.insert(schema.site).values({ organizationId: org!.id, slug, name, storeKind: "local", localPath }).returning())[0]!;
  const [a, b] = [await site("site-a", "Hôtel A", repos.a.repo), await site("site-b", "Hôtel B", repos.b.repo)];
  await db.insert(schema.siteMember).values([
    { siteId: a.id, userId: actors.editorA.id, role: "editor" },
    { siteId: b.id, userId: actors.editorB.id, role: "editor" },
  ]);
});

describe("deleteSite", () => {
  it("un éditeur du site ne peut pas le supprimer", async () => {
    await expect(settings.deleteSite(actors.editorA, "site-a", "Hôtel A")).rejects.toMatchObject({ code: "forbidden" });
    expect(await access.getSiteAccess(actors.owner, "site-a")).not.toBeNull();
  });

  it("refuse si le nom saisi ne correspond pas", async () => {
    await expect(settings.deleteSite(actors.owner, "site-a", "Autre nom")).rejects.toMatchObject({ code: "invalid" });
    expect(await access.getSiteAccess(actors.owner, "site-a")).not.toBeNull();
  });

  it("supprime le site du CMS (nom insensible à la casse), garde le dépôt et les autres sites, trace l'action", async () => {
    const headBefore = repos.a.git("rev-parse", "HEAD");
    await settings.deleteSite(actors.owner, "site-a", "  hôtel a ");
    expect(await access.getSiteAccess(actors.owner, "site-a")).toBeNull();
    expect(await access.getSiteAccess(actors.editorA, "site-a")).toBeNull();
    // Le dépôt Git est intact.
    expect(existsSync(repos.a.repo)).toBe(true);
    expect(repos.a.git("rev-parse", "HEAD")).toBe(headBefore);
    // L'autre site reste.
    expect(await access.getSiteAccess(actors.editorB, "site-b")).not.toBeNull();
    // Une trace reste au niveau de l'organisation.
    const rows = await db.select().from(schema.auditLog);
    expect(rows.find((row) => row.action === "site.delete")).toMatchObject({ target: "site-a", siteId: null });
    // Les membres du site supprimé ont disparu avec lui.
    const members = await db.select().from(schema.siteMember);
    expect(members.map((m) => m.userId)).toEqual([actors.editorB.id]);
  });

  it("le site peut être reconnecté ensuite avec la même adresse", async () => {
    const [org] = await db.select().from(schema.organization);
    const again = await db.insert(schema.site).values({ organizationId: org!.id, slug: "site-a", name: "Hôtel A", storeKind: "local", localPath: repos.a.repo }).returning();
    expect(again).toHaveLength(1);
  });
});
