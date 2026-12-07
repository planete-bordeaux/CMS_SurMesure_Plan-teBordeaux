/**
 * Prépare des données de test fraîches pour les parcours Playwright :
 * base SQLite, dépôts de démonstration et boîte aux lettres dans .data/e2e.
 */
import { rmSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const root = process.cwd();
const dir = join(root, ".data/e2e");
rmSync(dir, { recursive: true, force: true });

const env = {
  ...process.env,
  DATABASE_URL: `file:${join(dir, "cms.db")}`,
  DEMO_ROOT: join(dir, "repos"),
  SEED_OWNER_EMAIL: "agence@triaina.fr",
  SEED_OWNER_NAME: "Lucas",
  SEED_DEMO: "true",
  // Hébergeur simulé des tests (voir playwright.config.ts) : sert aussi l'aperçu visuel.
  DEMO_HOST_URL: "http://localhost:4400",
};
for (const script of ["scripts/db-migrate.ts", "scripts/demo-init.ts", "scripts/db-seed.ts"]) {
  execFileSync("pnpm", ["exec", "tsx", script], { cwd: root, env, stdio: "inherit" });
}
