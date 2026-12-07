import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

/** Garde-fous de la CI : actions épinglées par SHA, permissions minimales, contrôles de sécurité bloquants. */

const dir = join(process.cwd(), ".github/workflows");
const workflows = readdirSync(dir)
  .filter((f) => f.endsWith(".yml"))
  .map((f) => ({ file: f, text: readFileSync(join(dir, f), "utf8"), data: parse(readFileSync(join(dir, f), "utf8")) as Record<string, unknown> }));

describe("workflows GitHub Actions", () => {
  it("existent (vérification et sécurité)", () => {
    expect(workflows.map((w) => w.file).sort()).toEqual(["security.yml", "verify.yml"]);
  });

  it("épinglent chaque action sur un SHA de commit complet", () => {
    for (const w of workflows) {
      for (const [, ref] of w.text.matchAll(/uses:\s*[\w.-]+\/[\w.-]+@(\S+)/g)) expect(ref, w.file).toMatch(/^[0-9a-f]{40}$/);
    }
  });

  it("n'accordent que la lecture du dépôt", () => {
    for (const w of workflows) expect(w.data.permissions, w.file).toEqual({ contents: "read" });
  });

  it("bloquent sur les dépendances vulnérables et les secrets de l'historique", () => {
    const security = workflows.find((w) => w.file === "security.yml")!.text;
    expect(security).toContain("pnpm audit --prod");
    expect(security).toMatch(/sha256sum -c/);
    expect(security).toMatch(/gitleaks git .*--exit-code 1/);
    expect(security).not.toMatch(/continue-on-error:\s*true/);
  });

  it("installent les dépendances sans modifier le verrou", () => {
    expect(workflows.find((w) => w.file === "verify.yml")!.text).toContain("pnpm install --frozen-lockfile");
  });
});
