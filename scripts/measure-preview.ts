/**
 * Mesure de l'aperçu visuel sur un dépôt : quelle part des champs l'éditeur retrouve-t-il
 * dans les pages du site ? À lancer avant de brancher un nouveau site client.
 *
 *   pnpm apercu:mesure <dépôt> [contenu]      ex. pnpm apercu:mesure .data/repos/hotelvernet-copie pages
 *
 * Le dépôt doit contenir triaina.config.yml avec preview.dir (site généré versionné) et un
 * gabarit « preview » sur le contenu mesuré. Les pages sont servies en local, chargées dans
 * Chromium avec le script d'aperçu, puis reliées aux champs exactement comme dans l'éditeur.
 */
import { createServer } from "node:http";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import { parseConfig } from "../src/lib/config/parse";
import { collectionDir, EXTENSIONS } from "../src/lib/config/paths";
import { readData } from "../src/lib/content/document";
import { collectTargets, matchOutline } from "../src/lib/preview/match";
import { previewPagePath } from "../src/lib/preview/path";
import type { OutlineNode } from "../src/lib/preview/protocol";

const [repoArg, entryName] = process.argv.slice(2);
if (!repoArg) {
  console.error("Usage : pnpm apercu:mesure <dépôt> [contenu]");
  process.exit(1);
}
const repo = resolve(repoArg);
const parsed = parseConfig(readFileSync(join(repo, "triaina.config.yml"), "utf8"));
if (!parsed.ok) {
  console.error("triaina.config.yml contient des erreurs.");
  process.exit(1);
}
const config = parsed.config;
const entry = config.content.find((e) => (entryName ? e.name === entryName : e.type === "collection" && e.preview));
const siteDir = config.preview?.dir ? join(repo, config.preview.dir) : null;
if (!entry?.preview || entry.type !== "collection" || !siteDir) {
  console.error("Il faut preview.dir et une collection avec un gabarit « preview ».");
  process.exit(1);
}

const MIME: Record<string, string> = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml" };

/** Mêmes règles que le serveur d'aperçu : /x → x.html, x/index.html. */
function resolveFile(path: string): string | null {
  const clean = decodeURI(path.split("?")[0]!).replace(/^\/+/, "");
  const candidates = !clean || path.endsWith("/") ? [`${clean}index.html`] : extname(clean) ? [clean] : [`${clean}.html`, `${clean}/index.html`];
  for (const candidate of candidates) {
    const file = join(siteDir!, candidate);
    if (file.startsWith(siteDir!) && existsSync(file) && statSync(file).isFile()) return file;
  }
  return null;
}

const bridge = readFileSync(join(process.cwd(), "public/triaina-preview.js"), "utf8");
const server = createServer((req, res) => {
  if (req.url === "/__mesure__") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end("<!doctype html><body></body>");
    return;
  }
  const file = resolveFile(req.url ?? "/");
  if (!file) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});

async function main() {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  const origin = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  const browser = await chromium.launch();
  const context = await browser.newContext();
  await context.addInitScript(`window.__TRIAINA_PREVIEW__={origin:location.origin,prefix:"",status:200};${bridge}`);
  const page = await context.newPage();

  const total = { text: 0, textOk: 0, blank: 0, blankOk: 0, image: 0, imageOk: 0, pages: 0 };
  const worst: Array<{ path: string; missing: number }> = [];
  const locales = entry!.localized ? config.site.locales : [undefined];
  for (const locale of locales) {
    const dir = join(repo, collectionDir(entry!, locale));
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir)) {
      const ext = extname(file).slice(1);
      if (!EXTENSIONS[entry!.format].includes(ext)) continue;
      const values = readData(readFileSync(join(dir, file)), entry!.format);
      const pagePath = previewPagePath(entry!.preview, values, { locale, slug: file.slice(0, -ext.length - 1), siteUrls: [config.site.url] });
      if (!pagePath || !resolveFile(pagePath)) continue;

      await page.goto(`${origin}/__mesure__`);
      const outline = await page.evaluate(
        (src) =>
          new Promise<{ nodes: OutlineNode[] } | null>((done) => {
            window.addEventListener("message", (e) => e.data?.type === "outline" && done(e.data));
            const frame = document.createElement("iframe");
            frame.src = src;
            frame.style.cssText = "width:1280px;height:800px";
            document.body.appendChild(frame);
            setTimeout(() => done(null), 15000);
          }),
        pagePath,
      );
      if (!outline) continue;
      total.pages++;
      const targets = collectTargets(entry!.fields, values);
      const result = matchOutline(outline.nodes, targets, { values });
      let missing = 0;
      for (const t of targets) {
        // Le SEO vit dans <head> : il ne s'affiche pas dans la page.
        if (t.path[0] === "seo") continue;
        const ok = result.matched.has(t.path.join("."));
        const kind = t.kind === "image" ? "image" : t.blank ? "blank" : t.key ? "text" : null;
        if (kind) {
          total[kind]++;
          if (ok) total[`${kind}Ok`]++;
        }
        if (!ok && (t.kind === "image" || t.blank || t.key)) missing++;
      }
      worst.push({ path: pagePath, missing });
    }
  }

  const pct = (ok: number, all: number) => (all ? `${((ok / all) * 100).toFixed(1)} %` : "—");
  console.info(`\n${total.pages} pages mesurées (${entry!.label})`);
  console.info(`  Textes remplis    ${pct(total.textOk, total.text)}  (${total.textOk}/${total.text})`);
  console.info(`  Textes vides      ${pct(total.blankOk, total.blank)}  (${total.blankOk}/${total.blank})`);
  console.info(`  Images            ${pct(total.imageOk, total.image)}  (${total.imageOk}/${total.image})`);
  console.info("  (champs SEO exclus : ils ne s'affichent pas dans la page)");
  const top = worst.filter((w) => w.missing > 0).sort((a, b) => b.missing - a.missing).slice(0, 8);
  if (top.length) console.info(`\nPages avec le plus de champs non reliés :\n${top.map((w) => `  ${String(w.missing).padStart(4)}  ${w.path}`).join("\n")}`);
  await browser.close();
  server.close();
}

main().catch((error) => {
  console.error(error);
  server.close();
  process.exit(1);
});
