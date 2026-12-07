import { defineConfig, devices } from "@playwright/test";
import { join } from "node:path";

/**
 * Parcours de bout en bout sur une build de production isolée :
 * port 3100, dossier .next-e2e.nosync, données dans .data/e2e (recréées à chaque lancement),
 * hébergeur simulé sur le port 4400 pour le statut de publication.
 */

const E2E_DIR = join(process.cwd(), ".data/e2e");
const PORT = 3100;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? "github" : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "fr-FR",
    timezoneId: "Europe/Paris",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "ordinateur", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } }, testIgnore: /mobile\.spec/ },
    { name: "telephone", use: { ...devices["Pixel 7"] }, testMatch: /mobile\.spec/ },
  ],
  webServer: [
    {
      command: "node e2e/server.mjs",
      url: `http://localhost:${PORT}/connexion`,
      timeout: 300_000,
      reuseExistingServer: false,
      stdout: "pipe",
      env: {
        NEXT_DIST_DIR: ".next-e2e.nosync",
        E2E_PORT: String(PORT),
        NODE_ENV: "production",
        APP_URL: `http://localhost:${PORT}`,
        BETTER_AUTH_SECRET: "e2e-secret-triaina-cms-0123456789-abcdefghijklmnop",
        SECRET_BOX_KEY: "e2e-secret-box-triaina-cms-9876543210-zyxwvutsrqpon",
        DATABASE_URL: `file:${join(E2E_DIR, "cms.db")}`,
        DEMO_ROOT: join(E2E_DIR, "repos"),
        TRIAINA_MAILBOX: join(E2E_DIR, "mailbox.json"),
        ENABLE_DEV_MAILBOX: "true",
        ALLOW_LOCAL_REPOS: "true",
        AUTH_LINKS_PER_MINUTE: "100",
        AUTH_MODE: "link",
        ENABLE_DEMO_LOGIN: "true",
        AUTH_LINKS_PER_HOUR: "100",
        AUTH_VERIFY_PER_MINUTE: "100",
      },
    },
    {
      command: "node --import tsx scripts/demo-host.ts",
      port: 4400,
      timeout: 300_000,
      reuseExistingServer: false,
      env: {
        DEMO_ROOT: join(E2E_DIR, "repos"),
        DEMO_HOSTING_DIR: join(E2E_DIR, "hosting"),
        DEMO_HOST_PORT: "4400",
        DEMO_BUILD_DELAY_MS: "1500",
      },
    },
  ],
});
