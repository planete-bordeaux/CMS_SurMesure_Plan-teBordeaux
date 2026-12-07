import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrateDatabase } from "@/lib/db/migrate";

/**
 * Environnement de test isolé : base SQLite temporaire, dépôts git copiés
 * depuis le site de démonstration, boîte aux lettres de dev temporaire.
 */
export async function setupTestEnv() {
  const dir = mkdtempSync(join(tmpdir(), "triaina-test-"));
  process.env.DATABASE_URL = `file:${join(dir, "cms.db")}`;
  process.env.TRIAINA_MAILBOX = join(dir, "mailbox.json");
  await migrateDatabase(process.env.DATABASE_URL);
  return { dir };
}

/** Crée un dépôt git à partir du site de démo. */
export function createRepo(dir: string, name: string) {
  const repo = join(dir, name);
  cpSync(join(process.cwd(), "demo-site"), repo, { recursive: true, filter: (src) => !src.includes("/dist") });
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  git("add", "-A");
  git("commit", "-q", "-m", "Initial");
  return { repo, git };
}
