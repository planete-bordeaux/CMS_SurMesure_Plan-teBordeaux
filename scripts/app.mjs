/**
 * « Mode application » : build de production puis serveur local sur http://localhost:3000.
 * Navigation instantanée (rien n'est compilé à la volée comme avec `pnpm dev`).
 *
 * Reste pensé pour un usage local : dépôts locaux de démo autorisés et lien de connexion
 * affiché à l'écran (pas besoin de Brevo). `--no-build` relance le dernier build.
 */
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { resolveSecrets } from "./lib/secrets.mjs";

const require = createRequire(import.meta.url);
const next = require.resolve("next/dist/bin/next");
const port = process.env.PORT ?? "3000";

// Usage local : secrets générés une fois dans .data (jamais en ligne, voir scripts/lib/secrets.mjs).
mkdirSync(".data", { recursive: true });
resolveSecrets({ env: process.env, dataDir: ".data", production: false });

const env = {
  ...process.env,
  NEXT_DIST_DIR: ".next-app.nosync",
  ALLOW_LOCAL_REPOS: process.env.ALLOW_LOCAL_REPOS ?? "true",
  ENABLE_DEV_MAILBOX: process.env.ENABLE_DEV_MAILBOX ?? "true",
  // Accès démo en un clic sur l'écran de connexion (comptes de démonstration, localhost seulement).
  // Usage local : connexion par lien et accès démo (le mode verrouillé est le défaut en ligne).
  AUTH_MODE: process.env.AUTH_MODE ?? "link",
  ENABLE_DEMO_LOGIN: process.env.ENABLE_DEMO_LOGIN ?? "true",
  AUTH_LINKS_PER_HOUR: process.env.AUTH_LINKS_PER_HOUR ?? "100",
  AUTH_LINKS_PER_MINUTE: process.env.AUTH_LINKS_PER_MINUTE ?? "60",
};

if (!process.argv.includes("--no-build")) {
  execFileSync(process.execPath, [next, "build"], { stdio: "inherit", env });
}

const server = spawn(process.execPath, [next, "start", "-p", port], { stdio: "inherit", env });
const stop = () => {
  server.kill("SIGTERM");
  setTimeout(() => process.exit(0), 1500).unref();
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
server.on("exit", (code) => process.exit(code ?? 0));
