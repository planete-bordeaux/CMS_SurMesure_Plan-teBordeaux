import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

import { createRepo, setupTestEnv } from "./helpers";
import type { Actor } from "@/server/access";
import type * as SettingsModule from "@/server/services/settings";
import type * as DbModule from "@/lib/db/client";
import type * as SchemaModule from "@/lib/db/schema";

/** « Actualiser » : relit le dépôt modifié hors du CMS ; changement de branche réservé à l'agence. */

let actors: Record<"owner" | "editor" | "viewer" | "stranger", Actor>;
let repo: ReturnType<typeof createRepo>;
let settings: typeof SettingsModule;
let db: typeof DbModule.db;
let schema: typeof SchemaModule;

beforeAll(async () => {
  const { dir } = await setupTestEnv();
  repo = createRepo(dir, "site-r");
  settings = await import("@/server/services/settings");
  ({ db } = await import("@/lib/db/client"));
  schema = await import("@/lib/db/schema");
  const mk = async (email: string, name: string): Promise<Actor> => {
    const id = crypto.randomUUID();
    await db.insert(schema.user).values({ id, email, name, emailVerified: true });
    return { id, email, name };
  };
  actors = { owner: await mk("o@triaina.fr", "Owner"), editor: await mk("e@client.fr", "Éditrice"), viewer: await mk("v@client.fr", "Lecteur"), stranger: await mk("s@x.fr", "Inconnu") };
  const [org] = await db.insert(schema.organization).values({ name: "Triaina", slug: "triaina" }).returning();
  await db.insert(schema.organizationMember).values({ organizationId: org!.id, userId: actors.owner.id, role: "owner" });
  const [site] = await db.insert(schema.site).values({ organizationId: org!.id, slug: "site-r", name: "Site R", storeKind: "local", localPath: repo.repo }).returning();
  await db.insert(schema.siteMember).values([
    { siteId: site!.id, userId: actors.editor.id, role: "editor" },
    { siteId: site!.id, userId: actors.viewer.id, role: "viewer" },
  ]);
});

describe("refreshSite", () => {
  it("relit la branche et la configuration, même modifiées hors du CMS", async () => {
    const before = await settings.refreshSite(actors.editor, "site-r");
    expect(before).toMatchObject({ branch: "main", configFound: true, configErrors: 0 });
    expect(before.entries).toBeGreaterThan(0);

    // Un développeur ajoute un contenu à la config directement dans le dépôt.
    const config = join(repo.repo, "triaina.config.yml");
    appendFileSync(
      config,
      "\n  - name: ajout-dev\n    label: Ajouté par le développeur\n    type: file\n    path: content/ajout-dev.json\n    format: json\n    fields:\n      - { name: titre, type: string }\n",
    );
    repo.git("add", "-A");
    repo.git("commit", "-q", "-m", "Config modifiée hors du CMS");

    const after = await settings.refreshSite(actors.editor, "site-r");
    expect(after.entries).toBe(before.entries! + 1);
    expect(after.sha).toBe(repo.git("rev-parse", "HEAD"));
    expect(after.message).toBe("Config modifiée hors du CMS");
  });

  it("un lecteur ne peut pas forcer la relecture du dépôt (appels GitHub)", async () => {
    await expect(settings.refreshSite(actors.viewer, "site-r")).rejects.toMatchObject({ code: "forbidden" });
  });

  it("une personne sans accès ne peut pas actualiser le site", async () => {
    await expect(settings.refreshSite(actors.stranger, "site-r")).rejects.toMatchObject({ code: "not_found" });
  });

  it("changer de branche est réservé à l'agence, et refusé hors GitHub", async () => {
    await expect(settings.changeSiteBranch(actors.editor, "site-r", "autre")).rejects.toMatchObject({ code: "forbidden" });
    await expect(settings.changeSiteBranch(actors.owner, "site-r", "autre")).rejects.toMatchObject({ code: "invalid" });
  });
});
