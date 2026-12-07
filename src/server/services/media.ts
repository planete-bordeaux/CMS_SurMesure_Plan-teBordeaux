import "server-only";
import { basename, extensionOf } from "@/lib/config/paths";
import type { SiteConfig } from "@/lib/config/schema";
import { decodeText, encodeText } from "@/lib/content/document";
import { detectType } from "@/lib/security/mime";
import { sanitizeFilename, uniqueFilename } from "@/lib/security/filename";
import { sanitizeSvg } from "@/lib/security/sanitize-svg";
import { mediaUrl } from "@/lib/media-url";
import { entryHref } from "@/lib/routes";
import { ConflictError } from "@/lib/store/types";
import { can } from "@/lib/security/permissions";
import { requireSiteAccess, type Actor } from "../access";
import { openSite, type OpenedSite } from "../site-store";
import { recordAudit } from "../audit";
import { AppError, notFound } from "../errors";
import { touchSiteHead } from "./content";
import { searchIndex } from "./search";

/**
 * Médiathèque : liste, usages (pages où un média apparaît), envoi et suppression.
 * Les fichiers vivent dans le dépôt (media.dir) ; le contenu référence leur chemin public.
 */

export type MediaItem = {
  path: string;
  name: string;
  size: number;
  sha: string;
  ext: string;
  kind: "image" | "pdf" | "file";
  publicPath: string;
  url: string;
  usageCount: number;
};

export type MediaUsage = { title: string; subtitle: string; href: string; locale?: string };

function publicPathOf(config: SiteConfig, repoPath: string) {
  const media = config.media!;
  return `${media.public_path === "/" ? "" : media.public_path}/${repoPath.slice(media.dir.length + 1)}`;
}

const usageCache = new Map<string, { sha: string; usage: Map<string, MediaUsage[]> }>();

/** Usages de tous les médias : on cherche leur chemin public dans le texte brut des contenus. */
async function usageMap(actor: Actor, opened: OpenedSite): Promise<Map<string, MediaUsage[]>> {
  const head = await opened.store.head();
  const cached = usageCache.get(opened.access.site.id);
  if (cached?.sha === head.sha) return cached.usage;

  const media = opened.config.media!;
  const usage = new Map<string, MediaUsage[]>();
  const files = await opened.store.list(media.dir);
  const publicPaths = files.map((f) => ({ path: f.path, publicPath: publicPathOf(opened.config, f.path) }));

  for (const entry of opened.config.content) {
    const locales = entry.localized ? opened.config.site.locales : [undefined];
    for (const locale of locales) {
      const paths =
        entry.type === "collection"
          ? (await opened.store.list(entry.path.replaceAll("{locale}", locale ?? ""))).map((f) => f.path)
          : [entry.localized ? entry.path.replaceAll("{locale}", locale!) : entry.path];
      const docs = await opened.store.readMany(paths);
      docs.forEach((doc, i) => {
        if (!doc) return;
        const text = decodeText(doc.bytes);
        const slug = entry.type === "collection" ? basename(paths[i]!).replace(/\.[a-z]+$/i, "") : undefined;
        for (const media of publicPaths) {
          if (!text.includes(media.publicPath)) continue;
          const list = usage.get(media.path) ?? [];
          list.push({
            title: entry.type === "collection" ? (slug ?? entry.label) : entry.label,
            subtitle: entry.label,
            href: entryHref(opened.access.site.slug, entry, { locale, slug }),
            locale,
          });
          usage.set(media.path, list);
        }
      });
    }
  }

  // Titres lisibles (libellés des documents) à partir de l'index de recherche.
  try {
    const index = await searchIndex(actor, opened.access.site.slug);
    const titles = new Map(index.items.map((item) => [item.href, item.title]));
    for (const list of usage.values()) for (const u of list) u.title = titles.get(u.href) ?? u.title;
  } catch {}

  usageCache.set(opened.access.site.id, { sha: head.sha, usage });
  return usage;
}

async function openWithMedia(actor: Actor, siteSlug: string, permission: "site:read" | "media:write" = "site:read") {
  const access = await requireSiteAccess(actor, siteSlug, permission);
  const opened = await openSite(access);
  if (!opened.config.media) throw new AppError("Ce site n'a pas de dossier média configuré.");
  return opened;
}

export async function listMedia(actor: Actor, siteSlug: string, { withUsage = true }: { withUsage?: boolean } = {}) {
  const opened = await openWithMedia(actor, siteSlug);
  const media = opened.config.media!;
  const files = await opened.store.list(media.dir);
  // Les usages demandent de lire tous les contenus : calculés à part pour les grands sites.
  const usage = withUsage ? await usageMap(actor, opened) : null;
  const items: MediaItem[] = files
    .map((file) => {
      const ext = extensionOf(file.path) ?? "";
      return {
        path: file.path,
        name: basename(file.path),
        size: file.size,
        sha: file.sha,
        ext,
        kind: (["jpg", "jpeg", "png", "webp", "gif", "avif", "svg"].includes(ext) ? "image" : ext === "pdf" ? "pdf" : "file") as MediaItem["kind"],
        publicPath: publicPathOf(opened.config, file.path),
        url: mediaUrl(siteSlug, file.path, file.sha),
        usageCount: usage ? (usage.get(file.path)?.length ?? 0) : -1,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "fr", { numeric: true }));
  return {
    items,
    config: { dir: media.dir, publicPath: media.public_path, maxSizeMb: media.max_size_mb, accept: media.accept },
    canWrite: can(opened.access.role, "media:write"),
  };
}

/** Nombre d'usages de chaque média (chemin → nombre). */
export async function mediaUsageCounts(actor: Actor, siteSlug: string): Promise<Record<string, number>> {
  const opened = await openWithMedia(actor, siteSlug);
  const usage = await usageMap(actor, opened);
  return Object.fromEntries([...usage.entries()].map(([path, list]) => [path, list.length]));
}

export async function mediaUsage(actor: Actor, siteSlug: string, path: string): Promise<MediaUsage[]> {
  const opened = await openWithMedia(actor, siteSlug);
  if (opened.store.match(path).kind !== "media") throw notFound("Ce média");
  return (await usageMap(actor, opened)).get(path) ?? [];
}

export type UploadedFile = { name: string; bytes: Uint8Array };

/** Envoi de médias : vrai type vérifié, taille maximale, nom assaini, SVG nettoyés. Un seul commit. */
export async function uploadMedia(actor: Actor, siteSlug: string, files: UploadedFile[], ip?: string | null) {
  const opened = await openWithMedia(actor, siteSlug, "media:write");
  const media = opened.config.media!;
  if (files.length === 0) throw new AppError("Aucun fichier reçu.");
  if (files.length > 30) throw new AppError("30 fichiers maximum par envoi.");

  const taken = new Set((await opened.store.list(media.dir)).map((f) => basename(f.path)));
  const changes: Array<{ path: string; bytes: Uint8Array }> = [];
  const rejected: Array<{ name: string; reason: string }> = [];

  for (const file of files) {
    if (file.bytes.byteLength > media.max_size_mb * 1024 * 1024) {
      rejected.push({ name: file.name, reason: `Fichier trop lourd (${media.max_size_mb} Mo maximum).` });
      continue;
    }
    const detected = detectType(file.bytes);
    if (!detected) {
      rejected.push({ name: file.name, reason: "Format non reconnu (images JPG, PNG, WebP, GIF, AVIF, SVG ou PDF)." });
      continue;
    }
    const allowed = detected.extensions.filter((e) => media.accept.includes(e));
    if (allowed.length === 0) {
      rejected.push({ name: file.name, reason: `Le format ${detected.extensions[0]!.toUpperCase()} n'est pas accepté sur ce site.` });
      continue;
    }
    // L'extension suit le vrai type du fichier, pas le nom envoyé.
    const claimed = extensionOf(file.name);
    const extension = claimed && allowed.includes(claimed) ? claimed : allowed[0]!;
    let bytes = file.bytes;
    if (detected.mime === "image/svg+xml") {
      try {
        bytes = encodeText(sanitizeSvg(decodeText(file.bytes)));
      } catch {
        rejected.push({ name: file.name, reason: "Fichier SVG invalide." });
        continue;
      }
    }
    const name = uniqueFilename(sanitizeFilename(file.name, extension), taken);
    taken.add(name);
    changes.push({ path: `${media.dir}/${name}`, bytes });
  }

  if (changes.length === 0) return { uploaded: [], rejected };

  const message = changes.length === 1 ? `Ajout du média ${basename(changes[0]!.path)}` : `Ajout de ${changes.length} médias`;
  const commit = await opened.store.commit({
    message,
    author: { name: actor.name || actor.email, email: actor.email },
    changes,
    expected: Object.fromEntries(changes.map((c) => [c.path, null])),
  });
  await touchSiteHead(opened.access.site.id, commit, actor, message);
  await recordAudit({
    actor,
    organizationId: opened.access.site.organizationId,
    siteId: opened.access.site.id,
    action: "media.upload",
    target: changes.map((c) => basename(c.path)).join(", "),
    commitSha: commit.sha,
    ip,
  });
  return {
    uploaded: changes.map((c) => ({ path: c.path, name: basename(c.path), publicPath: publicPathOf(opened.config, c.path) })),
    rejected,
    commitSha: commit.sha,
  };
}

export async function deleteMedia(actor: Actor, siteSlug: string, input: { path: string; sha: string }, ip?: string | null) {
  const opened = await openWithMedia(actor, siteSlug, "media:write");
  if (opened.store.match(input.path).kind !== "media") throw notFound("Ce média");
  const usage = (await usageMap(actor, opened)).get(input.path) ?? [];
  if (usage.length > 0) throw new AppError(`Ce média est utilisé dans ${usage.length} contenu(s) : retirez-le d'abord.`, "conflict");
  const message = `Suppression du média ${basename(input.path)}`;
  try {
    const commit = await opened.store.commit({
      message,
      author: { name: actor.name || actor.email, email: actor.email },
      changes: [{ path: input.path, delete: true }],
      expected: { [input.path]: input.sha },
    });
    await touchSiteHead(opened.access.site.id, commit, actor, message);
    await recordAudit({
      actor,
      organizationId: opened.access.site.organizationId,
      siteId: opened.access.site.id,
      action: "media.delete",
      target: input.path,
      commitSha: commit.sha,
      ip,
    });
    return { commitSha: commit.sha };
  } catch (error) {
    if (error instanceof ConflictError) throw new AppError("Ce média a changé entre-temps. Rechargez la page.", "conflict");
    throw error;
  }
}
