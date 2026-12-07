/**
 * Hébergeur simulé pour la démo locale (le rôle de Cloudflare Pages ou Vercel).
 *
 * - surveille la branche main du dépôt de démo ;
 * - à chaque nouveau commit : statut « pending », export du commit, `node build.mjs`,
 *   puis « success » (ou « failure ») écrit dans .git/triaina-deploy.json ;
 * - sert la dernière version construite sur http://localhost:4321.
 *
 * Le CMS lit ce statut comme il lirait les checks GitHub : il ne sait rien du build.
 */
import { execFile, spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { promisify } from "node:util";
import { activeSeason, normalizeCalendar } from "../src/lib/seasons/resolve";

const run = promisify(execFile);
const ROOT = process.cwd();
const REPO = join(process.env.DEMO_ROOT ?? join(ROOT, ".data/repos"), "hotel-demo");
const SITES = process.env.DEMO_HOSTING_DIR ?? join(ROOT, ".data/hosting");
const PORT = Number(process.env.DEMO_HOST_PORT ?? 4321);
const PUBLIC_URL = `http://localhost:${PORT}`;
/** Durée minimale d'une publication, pour que le badge « Publication en cours… » soit visible. */
const MIN_BUILD_MS = Number(process.env.DEMO_BUILD_DELAY_MS ?? 4000);

let current: string | null = null;
let building: string | null = null;

async function statusFile() {
  const { stdout } = await run("git", ["rev-parse", "--absolute-git-dir"], { cwd: REPO });
  return join(stdout.trim(), "triaina-deploy.json");
}

async function setStatus(sha: string, state: "pending" | "success" | "failure") {
  const file = await statusFile();
  let all: Record<string, unknown> = {};
  try {
    all = JSON.parse(await readFile(file, "utf8"));
  } catch {}
  all[sha] = { state, url: PUBLIC_URL, provider: "Hébergeur local (démo)", updatedAt: new Date().toISOString() };
  // On ne garde que les 50 derniers statuts.
  const entries = Object.entries(all).slice(-50);
  await writeFile(file, JSON.stringify(Object.fromEntries(entries), null, 2));
}

async function deploy(sha: string) {
  building = sha;
  const started = Date.now();
  console.info(`→ Publication de ${sha.slice(0, 7)}…`);
  await setStatus(sha, "pending");
  const work = await mkdtemp(join(tmpdir(), "triaina-build-"));
  const out = join(SITES, sha);
  try {
    // Export du commit (et non de la copie de travail), comme un vrai hébergeur.
    await new Promise<void>((resolve, reject) => {
      const archive = spawn("git", ["archive", "--format=tar", sha], { cwd: REPO });
      const tar = spawn("tar", ["-x", "-C", work]);
      archive.stdout.pipe(tar.stdin);
      tar.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`tar ${code}`))));
      archive.on("error", reject);
    });
    await mkdir(SITES, { recursive: true });
    await run("node", [join(work, "build.mjs"), out], { cwd: work });
    const elapsed = Date.now() - started;
    if (elapsed < MIN_BUILD_MS) await new Promise((r) => setTimeout(r, MIN_BUILD_MS - elapsed));
    current = out;
    await setStatus(sha, "success");
    console.info(`✓ En ligne : ${sha.slice(0, 7)} → ${PUBLIC_URL}`);
  } catch (error) {
    await setStatus(sha, "failure");
    console.error(`✗ Échec de la publication ${sha.slice(0, 7)} :`, (error as Error).message);
  } finally {
    building = null;
    await rm(work, { recursive: true, force: true });
  }
}

async function head() {
  const { stdout } = await run("git", ["rev-parse", "refs/heads/main"], { cwd: REPO });
  return stdout.trim();
}

let lastSeen: string | null = null;
async function poll() {
  try {
    const sha = await head();
    if (sha !== lastSeen && !building) {
      lastSeen = sha;
      await deploy(sha);
    }
  } catch (error) {
    console.error("Dépôt de démo introuvable. Lancez d'abord : pnpm demo:init", (error as Error).message);
  }
  setTimeout(poll, 1000);
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".pdf": "application/pdf",
};

// Arrêt propre (Playwright, Ctrl+C).
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => process.exit(0));

/**
 * Saison servie, comme le ferait un serveur Node (Railway…) : calculée à CHAQUE requête depuis le
 * calendrier publié (`saisons.json`), sans nouvelle publication. `?_season=` force une saison
 * pour l'aperçu du CMS (page servie en noindex).
 */
async function seasonFor(root: string, requested: string | null): Promise<{ id: string | null; forcedByQuery: boolean }> {
  try {
    const calendar = normalizeCalendar(JSON.parse(await readFile(join(root, "saisons.json"), "utf8")), { default: "" });
    const ids = new Set([calendar.default, ...calendar.periods.map((p) => p.season), calendar.forced?.season].filter(Boolean) as string[]);
    if (requested && ids.has(requested)) return { id: requested, forcedByQuery: true };
    return { id: activeSeason(calendar).season, forcedByQuery: false };
  } catch {
    return { id: null, forcedByQuery: false };
  }
}

async function firstFile(candidates: string[]): Promise<string | null> {
  for (const candidate of candidates) {
    try {
      const info = await stat(candidate);
      return info.isDirectory() ? (await firstFile([join(candidate, "index.html")])) : candidate;
    } catch {
      // suivant
    }
  }
  return null;
}

createServer(async (req, res) => {
  if (!current) {
    res.writeHead(503, { "content-type": "text/html; charset=utf-8" });
    res.end("<p style='font-family:sans-serif;padding:40px'>Publication en cours…</p>");
    return;
  }
  const parsed = new URL(req.url ?? "/", PUBLIC_URL);
  let url = decodeURIComponent(parsed.pathname);
  const root = current;
  let season = url.startsWith("/assets/") ? { id: null as string | null, forcedByQuery: false } : await seasonFor(root, parsed.searchParams.get("_season"));
  // Version saisonnière indépendante : /hiver/fr/… sert la saison « hiver » à sa propre adresse (indexable).
  const [, first, ...rest] = url.split("/");
  if (first && /^[a-z0-9][a-z0-9_-]*$/.test(first)) {
    const known = await stat(join(root, "__saisons", first)).then((info) => info.isDirectory(), () => false);
    if (known) {
      season = { id: first, forcedByQuery: false };
      url = `/${rest.join("/")}`;
    }
  }
  const base = season.id ? join(root, "__saisons", season.id) : root;
  const file = normalize(join(base, url));
  if (!file.startsWith(root)) {
    res.writeHead(403).end();
    return;
  }
  const found = await firstFile([file, ...(base === root ? [] : [normalize(join(root, url))])]);
  if (!found) {
    res.writeHead(404, { "content-type": "text/html; charset=utf-8" }).end("<p style='font-family:sans-serif;padding:40px'>Page introuvable.</p>");
    return;
  }
  let body: Buffer | string = await readFile(found);
  const type = TYPES[extname(found)] ?? "application/octet-stream";
  const headers: Record<string, string> = { "content-type": type, "cache-control": "no-store" };
  if (season.id) headers["x-triaina-season"] = season.id;
  if (season.forcedByQuery && type.startsWith("text/html")) {
    // Aperçu d'une saison demandée : jamais indexé.
    body = body.toString("utf8").replace("<head>", '<head>\n<meta name="robots" content="noindex">');
    headers["x-robots-tag"] = "noindex";
  }
  res.writeHead(200, headers);
  res.end(body);
}).listen(PORT, () => {
  console.info(`Hébergeur de démo : ${PUBLIC_URL} (dépôt ${REPO})`);
  void poll();
});
