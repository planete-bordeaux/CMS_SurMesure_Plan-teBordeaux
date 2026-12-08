"use client";

import * as React from "react";
import type { Editor } from "@tiptap/react";
import { ExternalLink, FileText, FolderOpen, Globe, Link2, Mail, Pencil, Phone, Unlink } from "lucide-react";
import { isSafeUrl } from "@/lib/content/validate";
import { mediaSrc } from "@/lib/media-src";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";
import { useEditor } from "../editor-context";

/** Un lien du texte : sa plage dans le document Tiptap, son adresse et son texte. */
export type LinkRange = { from: number; to: number; href: string; text: string };

/** Liens du texte, dans l'ordre (morceaux voisins de même adresse réunis : gras ou police d'accent dans un lien). */
export function linksOf(editor: Editor): LinkRange[] {
  const type = editor.schema.marks.link;
  if (!type) return [];
  const out: LinkRange[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (!node.isText) return;
    const mark = node.marks.find((m) => m.type === type);
    if (!mark) return;
    const href = String(mark.attrs.href ?? "");
    const last = out[out.length - 1];
    if (last && last.to === pos && last.href === href) {
      last.to = pos + node.nodeSize;
      last.text += node.text ?? "";
    } else {
      out.push({ from: pos, to: pos + node.nodeSize, href, text: node.text ?? "" });
    }
  });
  return out;
}

const FILE_EXT = /\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|csv|txt|zip|rtf|jpe?g|png|gif|webp|svg|mp3|mp4|mov)(?:[?#]|$)/i;

export type LinkKind = "file" | "page" | "external" | "email" | "phone";

export function linkKind(href: string): LinkKind {
  if (/^mailto:/i.test(href)) return "email";
  if (/^tel:/i.test(href)) return "phone";
  if (FILE_EXT.test(href)) return "file";
  if (/^https?:\/\//i.test(href)) return "external";
  return "page";
}

/**
 * Attributs d'un lien dont l'adresse change : on garde ses réglages (classe, data-*), et le type de fichier affiché
 * par le site (data-ext="pdf" → badge « PDF ») suit le nouveau fichier.
 */
export function linkAttributes(href: string, current: Record<string, unknown> | undefined): { href: string; data?: Record<string, string> | null } {
  const data = current?.data && typeof current.data === "object" ? { ...(current.data as Record<string, string>) } : null;
  if (!data || !("data-ext" in data)) return { href };
  const ext = linkKind(href) === "file" ? /\.(\w+)(?:[?#]|$)/.exec(href)?.[1]?.toLowerCase() : undefined;
  if (ext) data["data-ext"] = ext;
  else delete data["data-ext"];
  return { href, data: Object.keys(data).length ? data : null };
}

/** Ce que la personne doit reconnaître : le nom du fichier (PDF…), l'adresse e-mail, ou le chemin de la page. */
export function linkTarget(href: string): string {
  const kind = linkKind(href);
  if (kind === "email" || kind === "phone") return href.replace(/^(mailto|tel):/i, "");
  if (kind === "file") {
    const name = href.split(/[?#]/)[0]!.split("/").pop() ?? href;
    try {
      return decodeURIComponent(name);
    } catch {
      return name;
    }
  }
  return href.replace(/^https?:\/\/(www\.)?/i, "");
}

/** Adresse à ouvrir dans un nouvel onglet : média du dépôt (proxy du CMS), sinon le site, sinon l'adresse telle quelle. */
function openHref(href: string, siteSlug: string, media: Parameters<typeof mediaSrc>[1], siteUrl: string | null | undefined): string | null {
  if (/^(https?:|mailto:|tel:)/i.test(href)) return href;
  if (!href.startsWith("/") || href.startsWith("//")) return null;
  const fromRepo = mediaSrc(siteSlug, media, href);
  if (fromRepo) return fromRepo;
  return siteUrl ? `${siteUrl.replace(/\/$/, "")}${href}` : null;
}

const ICONS: Record<LinkKind, React.ComponentType<{ className?: string }>> = {
  file: FileText,
  page: Link2,
  external: Globe,
  email: Mail,
  phone: Phone,
};

/** Formulaire d'adresse d'un lien (barre d'outils et liste des liens) : saisie, fichier de la médiathèque, retrait. */
export function LinkForm({
  initial,
  onApply,
  onRemove,
  onPickFile,
}: {
  initial: string;
  onApply: (href: string) => void;
  onRemove?: () => void;
  onPickFile?: () => void;
}) {
  const [href, setHref] = React.useState(initial);
  const [error, setError] = React.useState(false);
  const id = React.useId();
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const value = href.trim();
        if (!value) {
          onRemove?.();
          return;
        }
        if (!isSafeUrl(value)) {
          setError(true);
          return;
        }
        onApply(value);
      }}
    >
      <label htmlFor={id} className="text-xs font-medium text-muted">
        {t("richtext.linkPrompt")}
      </label>
      <Input
        id={id}
        value={href}
        onChange={(e) => {
          setHref(e.target.value);
          setError(false);
        }}
        placeholder="https://… ou /fr/contact"
        autoFocus
        aria-invalid={error || undefined}
      />
      {error && <p className="text-xs text-danger">{t("fields.invalidUrl")}</p>}
      {onPickFile && (
        <Button type="button" size="sm" variant="ghost" className="w-full justify-start" onClick={onPickFile}>
          <FolderOpen /> {t("richtext.linkFromLibrary")}
        </Button>
      )}
      <div className="flex justify-between gap-2">
        {onRemove ? (
          <Button type="button" size="sm" variant="destructive-ghost" onClick={onRemove}>
            <Unlink /> {t("richtext.unlink")}
          </Button>
        ) : (
          <span />
        )}
        <Button type="submit" size="sm" variant="primary">
          {t("richtext.linkApply")}
        </Button>
      </div>
    </form>
  );
}

/** Choisit un fichier de la médiathèque (ou en téléverse un) et renvoie son adresse publique. */
export function usePickLinkFile() {
  const { pickMedia, media } = useEditor();
  return async (current: string | null): Promise<string | null> => {
    const fromLibrary = current && media && current.startsWith(`${media.public_path === "/" ? "" : media.public_path}/`) ? current : null;
    return pickMedia({ kind: "file", current: fromLibrary });
  };
}

function LinkRow({ editor, link, active, locked }: { editor: Editor; link: LinkRange; active: boolean; locked: boolean }) {
  const { siteSlug, media, siteUrl } = useEditor();
  const pickFile = usePickLinkFile();
  const [editing, setEditing] = React.useState(false);
  const kind = linkKind(link.href);
  const Icon = ICONS[kind];
  const open = link.href ? openHref(link.href, siteSlug, media, siteUrl) : null;
  const target = link.href ? linkTarget(link.href) : t("richtext.noHref");

  // Les actions visent toujours cette plage (le curseur peut être ailleurs dans le texte).
  const setHref = (href: string) => {
    const current = editor.state.doc.nodeAt(link.from)?.marks.find((m) => m.type.name === "link")?.attrs;
    editor.chain().focus().setTextSelection({ from: link.from, to: link.to }).extendMarkRange("link").setLink(linkAttributes(href, current)).run();
  };
  const unset = () => {
    editor.chain().focus().setTextSelection({ from: link.from, to: link.to }).extendMarkRange("link").unsetLink().run();
  };
  const replaceFile = async () => {
    setEditing(false);
    const picked = await pickFile(link.href);
    if (picked) setHref(picked);
  };

  return (
    <li
      className={cn("flex items-center gap-2 rounded-md px-2 py-1.5", active ? "bg-accent-soft/60" : "hover:bg-surface-2")}
      data-link-row
      data-active={active || undefined}
    >
      <span className={cn("grid size-7 shrink-0 place-items-center rounded-md ring-1 ring-border", kind === "file" ? "bg-surface text-accent-text" : "bg-surface-2 text-muted")}>
        <Icon className="size-3.5" />
      </span>
      <button
        type="button"
        className="min-w-0 flex-1 text-left focus-ring rounded"
        data-focus-ring
        onClick={() => editor.chain().focus().setTextSelection({ from: link.from, to: link.to }).run()}
        title={link.href}
      >
        <span className="block truncate text-xs font-medium">{link.text.trim() || target}</span>
        <span className={cn("block truncate text-xs", kind === "file" ? "font-medium text-accent-text" : "font-mono text-subtle")}>
          {kind === "file" && <span className="mr-1 rounded bg-surface-3 px-1 py-px font-mono text-[10px] uppercase text-muted">{(/\.(\w+)(?:[?#]|$)/.exec(link.href)?.[1] ?? "").toUpperCase()}</span>}
          {target}
        </span>
      </button>
      <div className="flex shrink-0 items-center">
        {open && (
          <Tooltip content={kind === "file" ? t("richtext.linkOpenFile") : t("richtext.linkOpen")}>
            <Button asChild size="icon-sm" variant="ghost">
              <a href={open} target="_blank" rel="noopener noreferrer" aria-label={`${t("richtext.linkOpen")} ${target}`}>
                <ExternalLink />
              </a>
            </Button>
          </Tooltip>
        )}
        {!locked && (
          <>
            <Tooltip content={t("richtext.linkReplaceFile")}>
              <Button type="button" size="icon-sm" variant="ghost" onClick={replaceFile} aria-label={`${t("richtext.linkReplaceFile")} : ${target}`}>
                <FolderOpen />
              </Button>
            </Tooltip>
            <Popover open={editing} onOpenChange={setEditing}>
              <Tooltip content={t("richtext.linkEdit")}>
                <PopoverTrigger asChild>
                  <Button type="button" size="icon-sm" variant="ghost" aria-label={`${t("richtext.linkEdit")} : ${target}`}>
                    <Pencil />
                  </Button>
                </PopoverTrigger>
              </Tooltip>
              <PopoverContent align="end" className="w-80">
                <LinkForm
                  initial={link.href}
                  onApply={(href) => {
                    setHref(href);
                    setEditing(false);
                  }}
                  onRemove={() => {
                    unset();
                    setEditing(false);
                  }}
                  onPickFile={replaceFile}
                />
              </PopoverContent>
            </Popover>
            <Tooltip content={t("richtext.unlink")}>
              <Button type="button" size="icon-sm" variant="destructive-ghost" onClick={unset} aria-label={`${t("richtext.unlink")} : ${target}`}>
                <Unlink />
              </Button>
            </Tooltip>
          </>
        )}
      </div>
    </li>
  );
}

/**
 * Liens du texte sous le champ : on voit à quoi chaque lien renvoie (nom du PDF, page, site), on l'ouvre,
 * on remplace le fichier par un autre de la médiathèque, on modifie l'adresse ou on retire le lien.
 */
export function LinkList({ editor, locked }: { editor: Editor; locked: boolean }) {
  const [, force] = React.useReducer((x: number) => x + 1, 0);
  React.useEffect(() => {
    editor.on("transaction", force);
    return () => {
      editor.off("transaction", force);
    };
  }, [editor]);

  const links = linksOf(editor);
  if (!links.length) return null;
  const { from, to } = editor.state.selection;
  return (
    <div className="border-t border-border bg-surface-2/40 px-1.5 py-1.5" onClick={(e) => e.stopPropagation()} data-rich-links>
      <p className="px-2 pb-1 text-[11px] font-medium uppercase tracking-wide text-subtle">
        {t("richtext.links", { count: links.length })}
      </p>
      <ul className="max-h-64 space-y-0.5 overflow-y-auto">
        {links.map((link, i) => (
          <LinkRow key={`${i}-${link.href}`} editor={editor} link={link} locked={locked} active={editor.isFocused && from >= link.from && to <= link.to && from <= link.to} />
        ))}
      </ul>
    </div>
  );
}
