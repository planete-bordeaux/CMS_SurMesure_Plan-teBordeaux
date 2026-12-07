/**
 * Serveur des tests de bout en bout : données fraîches, build de production,
 * puis `next start` dans un processus direct (arrêté proprement par Playwright).
 */
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const port = process.env.E2E_PORT ?? "3100";
const run = (args) => execFileSync("pnpm", ["exec", ...args], { stdio: "inherit", env: process.env });

run(["tsx", "e2e/prepare.ts"]);
if (!process.env.E2E_SKIP_BUILD) run(["next", "build"]);

const next = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "start", "-p", port], { stdio: "inherit", env: process.env });
const stop = () => {
  next.kill("SIGTERM");
  setTimeout(() => process.exit(0), 1500).unref();
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
next.on("exit", (code) => process.exit(code ?? 0));
