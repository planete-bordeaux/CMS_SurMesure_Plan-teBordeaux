import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LocalStore } from "./local-store";
import { ConflictError } from "./types";
import { GuardedStore, PathForbiddenError } from "./guard";
import { parseConfig } from "@/lib/config/parse";

const text = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes);
const bytes = (value: string) => new TextEncoder().encode(value);
const author = { name: "Claire Martin", email: "claire@hotel.fr" };

let dir: string;
let store: LocalStore;

function run(...args: string[]) {
  return execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "triaina-local-"));
  run("init", "-q", "-b", "main");
  run("config", "user.name", "Test");
  run("config", "user.email", "test@example.com");
  mkdirSync(join(dir, "content/pages/fr"), { recursive: true });
  mkdirSync(join(dir, "site/assets/medias"), { recursive: true });
  writeFileSync(join(dir, "content/pages/fr/accueil.json"), '{\n  "page": "Accueil"\n}\n');
  writeFileSync(join(dir, "content/pages/fr/contact.json"), '{\n  "page": "Contact"\n}\n');
  writeFileSync(join(dir, "content/reglages.json"), '{\n  "telephone": "01 02"\n}\n');
  writeFileSync(join(dir, "site/assets/medias/lac.webp"), Buffer.from([0x52, 0x49, 0x46, 0x46, 0, 1, 2, 255]));
  writeFileSync(join(dir, "package.json"), "{}\n");
  writeFileSync(
    join(dir, "triaina.config.yml"),
    `site: { name: Démo, locales: [fr] }
media: { dir: site/assets/medias, public_path: /assets/medias }
content:
  - { name: pages, type: collection, path: "content/pages/{locale}", fields: [{ name: page, type: string }] }
  - { name: reglages, type: file, path: content/reglages.json, fields: [{ name: telephone, type: string }] }
`,
  );
  run("add", "-A");
  run("commit", "-q", "-m", "Initial");
  store = new LocalStore(dir, "main");
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("LocalStore", () => {
  it("lit la tête, les dossiers et les fichiers (y compris binaires)", async () => {
    const head = await store.head();
    expect(head.sha).toBe(run("rev-parse", "HEAD"));
    const files = await store.list("content/pages/fr");
    expect(files.map((f) => f.path).sort()).toEqual(["content/pages/fr/accueil.json", "content/pages/fr/contact.json"]);
    expect(files[0]!.sha).toMatch(/^[0-9a-f]{40}$/);
    const file = await store.read("content/pages/fr/accueil.json");
    expect(text(file?.bytes)).toBe('{\n  "page": "Accueil"\n}\n');
    expect(file?.sha).toBe(run("rev-parse", "HEAD:content/pages/fr/accueil.json"));
    const media = await store.read("site/assets/medias/lac.webp");
    expect(Array.from(media!.bytes)).toEqual([0x52, 0x49, 0x46, 0x46, 0, 1, 2, 255]);
    expect(await store.read("inexistant.json")).toBeNull();
  });

  it("lit plusieurs fichiers d'un coup, en gardant l'ordre", async () => {
    const files = await store.readMany(["content/reglages.json", "absent.json", "content/pages/fr/contact.json"]);
    expect(files.map((f) => f && text(f.bytes))).toEqual(['{\n  "telephone": "01 02"\n}\n', null, '{\n  "page": "Contact"\n}\n']);
  });

  it("commite plusieurs fichiers atomiquement, au nom de l'auteur", async () => {
    const before = await store.read("content/reglages.json");
    const result = await store.commit({
      message: "Mise à jour : Réglages",
      author,
      changes: [
        { path: "content/reglages.json", bytes: bytes('{\n  "telephone": "04 50"\n}\n') },
        { path: "site/assets/medias/nouveau.webp", bytes: new Uint8Array([1, 2, 3]) },
        { path: "content/pages/fr/contact.json", delete: true },
      ],
      expected: { "content/reglages.json": before!.sha, "site/assets/medias/nouveau.webp": null },
    });
    expect(result.sha).toBe(run("rev-parse", "main"));
    expect(run("log", "-1", "--format=%an <%ae> | %cn | %s")).toBe("Claire Martin <claire@hotel.fr> | Triaina CMS | Mise à jour : Réglages");
    expect(run("show", "--name-status", "--format=", "HEAD").split("\n").sort()).toEqual([
      "A\tsite/assets/medias/nouveau.webp",
      "D\tcontent/pages/fr/contact.json",
      "M\tcontent/reglages.json",
    ]);
    // La copie de travail suit, et reste propre.
    expect(readFileSync(join(dir, "content/reglages.json"), "utf8")).toContain("04 50");
    expect(existsSync(join(dir, "content/pages/fr/contact.json"))).toBe(false);
    expect(run("status", "--porcelain")).toBe("");
  });

  it("refuse l'écriture si le fichier a changé (conflit)", async () => {
    const before = await store.read("content/reglages.json");
    await store.commit({
      message: "Autre modification",
      author,
      changes: [{ path: "content/reglages.json", bytes: bytes("{}\n") }],
      expected: { "content/reglages.json": before!.sha },
    });
    await expect(
      store.commit({
        message: "Ma modification",
        author,
        changes: [{ path: "content/reglages.json", bytes: bytes('{"a":1}\n') }],
        expected: { "content/reglages.json": before!.sha },
      }),
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(
      store.commit({
        message: "Création",
        author,
        changes: [{ path: "content/pages/fr/accueil.json", bytes: bytes("{}\n") }],
        expected: { "content/pages/fr/accueil.json": null },
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("sérialise les commits concurrents sans en perdre", async () => {
    await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        store.commit({
          message: `Commit ${i}`,
          author,
          changes: [{ path: `content/pages/fr/p${i}.json`, bytes: bytes(`{"i":${i}}\n`) }],
          expected: { [`content/pages/fr/p${i}.json`]: null },
        }),
      ),
    );
    expect((await store.list("content/pages/fr")).length).toBe(7);
  });

  it("ne remplace pas une modification locale de la copie de travail", async () => {
    writeFileSync(join(dir, "content/reglages.json"), "modif locale\n");
    const before = await store.read("content/reglages.json");
    await store.commit({
      message: "Via le CMS",
      author,
      changes: [{ path: "content/reglages.json", bytes: bytes("cms\n") }],
      expected: { "content/reglages.json": before!.sha },
    });
    expect(readFileSync(join(dir, "content/reglages.json"), "utf8")).toBe("modif locale\n");
    expect(text((await store.read("content/reglages.json"))!.bytes)).toBe("cms\n");
  });

  it("donne l'historique, une version passée et le détail d'un commit", async () => {
    const first = await store.read("content/reglages.json");
    const commit = await store.commit({
      message: "Téléphone\n\nDétail",
      author,
      changes: [{ path: "content/reglages.json", bytes: bytes('{\n  "telephone": "05"\n}\n') }],
      expected: { "content/reglages.json": first!.sha },
    });
    const log = await store.log({ paths: ["content/reglages.json"], limit: 10 });
    expect(log.map((c) => c.message)).toEqual(["Téléphone\n\nDétail", "Initial"]);
    expect(log[0]!.author).toEqual(author);
    const old = await store.read("content/reglages.json", log[1]!.sha);
    expect(text(old!.bytes)).toContain("01 02");
    const detail = await store.commitDetail(commit.sha);
    expect(detail?.parent).toBe(log[1]!.sha);
    expect(detail?.files).toEqual([{ path: "content/reglages.json", status: "modified" }]);
    const root = await store.commitDetail(log[1]!.sha);
    expect(root?.parent).toBeNull();
    expect(root?.files.length).toBe(6);
    expect(await store.log({ paths: ["content/reglages.json"], limit: 1, skip: 1 })).toHaveLength(1);
  });

  it("lit le statut de déploiement écrit par l'hébergeur simulé", async () => {
    const head = await store.head();
    expect(await store.deployStatus(head.sha)).toEqual({ state: "unknown" });
    writeFileSync(join(dir, ".git/triaina-deploy.json"), JSON.stringify({ [head.sha]: { state: "success", url: "http://localhost:4321" } }));
    expect(await store.deployStatus(head.sha)).toMatchObject({ state: "success" });
  });
});

describe("GuardedStore", () => {
  async function guarded(allowConfig = false) {
    const raw = await GuardedStore.readConfig(store);
    const result = parseConfig(text(raw!.bytes));
    if (!result.ok) throw new Error("config");
    return new GuardedStore(store, result.config, { allowConfig });
  }

  it("autorise les contenus et médias déclarés", async () => {
    const g = await guarded();
    expect(await g.read("content/pages/fr/accueil.json")).not.toBeNull();
    expect(await g.read("site/assets/medias/lac.webp")).not.toBeNull();
    expect((await g.list("content/pages/fr")).length).toBe(2);
  });

  it.each([
    "package.json",
    "../etc/passwd",
    "/etc/passwd",
    ".git/config",
    ".github/workflows/deploy.yml",
    "content/pages/fr/../../../package.json",
    "content/pages/de/accueil.json",
    "site/assets/medias/../../package.json",
  ])("refuse %s", async (path) => {
    const g = await guarded();
    await expect(g.read(path)).rejects.toBeInstanceOf(PathForbiddenError);
    await expect(g.commit({ message: "x", author, changes: [{ path, bytes: bytes("x") }], expected: {} })).rejects.toBeInstanceOf(
      PathForbiddenError,
    );
  });

  it("réserve le fichier de config à l'agence", async () => {
    await expect((await guarded(false)).read("triaina.config.yml")).rejects.toBeInstanceOf(PathForbiddenError);
    expect(await (await guarded(true)).read("triaina.config.yml")).not.toBeNull();
  });

  it("refuse de lister un dossier non déclaré", async () => {
    const g = await guarded();
    await expect(g.list("content")).rejects.toBeInstanceOf(PathForbiddenError);
    await expect(g.list(".git")).rejects.toBeInstanceOf(PathForbiddenError);
  });
});
