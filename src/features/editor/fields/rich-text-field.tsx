"use client";

import * as React from "react";
import { EditorContent, useEditor as useTiptap, type Editor } from "@tiptap/react";
import { Mark, Node as TiptapNode, Extension } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import { Markdown } from "@tiptap/markdown";
import {
  Bold,
  CornerDownLeft,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListOrdered,
  Quote,
  Redo2,
  Undo2,
} from "lucide-react";
import type { Field as FieldDef } from "@/lib/config/schema";
import type { Path } from "@/lib/content/document";
import { visibleLength } from "@/lib/content/text";
import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";
import { fieldId, useEditor } from "../editor-context";
import { LinkForm, LinkList, linkAttributes, linkTarget, usePickLinkFile } from "./rich-text-links";

/** Document « en ligne » : pas de paragraphe, seulement du texte, des retours à la ligne et des styles. */
const TRAILING_BREAK = /(?:<br\s*\/?>)+\s*$/i;

const InlineDocument = TiptapNode.create({ name: "doc", topNode: true, content: "inline*" });

/**
 * <span class="…"> du site (police d'accent « signature », couleur de la charte…) : gardé tel quel, avec ses
 * réglages data-*, pour qu'une modification du texte ne perde pas la mise en forme (voir sanitize-html.ts).
 */
const SiteSpan = Mark.create({
  name: "siteSpan",
  inclusive: false,
  addAttributes() {
    return {
      attrs: {
        default: {},
        parseHTML: (el) =>
          Object.fromEntries([...el.attributes].filter((a) => a.name === "class" || a.name.startsWith("data-")).map((a) => [a.name, a.value])),
        renderHTML: (attrs) => attrs.attrs as Record<string, string>,
      },
    };
  },
  parseHTML() {
    return [
      {
        tag: "span",
        getAttrs: (el) => ([...(el as HTMLElement).attributes].some((a) => a.name === "class" || a.name.startsWith("data-")) ? null : false),
      },
    ];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", HTMLAttributes, 0];
  },
});

/** <small> (mentions, précisions) : gardé tel quel. */
const Small = Mark.create({
  name: "small",
  parseHTML() {
    return [{ tag: "small" }];
  },
  renderHTML() {
    return ["small", 0];
  },
});

/**
 * Réglages data-* d'un lien du site (ex. class="doc-a" data-ext="pdf" : badge « PDF » des liens documents) : gardés
 * tels quels (la classe l'est déjà par l'extension Lien). Sans eux, modifier le texte effacerait le badge.
 */
const LinkDataAttributes = Extension.create({
  name: "linkDataAttributes",
  addGlobalAttributes() {
    return [
      {
        types: ["link"],
        attributes: {
          data: {
            default: null,
            parseHTML: (el) => {
              const found = Object.fromEntries([...el.attributes].filter((a) => /^data-[a-z0-9-]+$/.test(a.name)).map((a) => [a.name, a.value]));
              return Object.keys(found).length ? found : null;
            },
            renderHTML: (attrs) => (attrs.data as Record<string, string> | null) ?? {},
          },
        },
      },
    ];
  },
});

/** En mode en ligne, Entrée insère un retour à la ligne (<br>) au lieu d'un paragraphe. */
const EnterAsHardBreak = Extension.create({
  name: "enterAsHardBreak",
  addKeyboardShortcuts() {
    return { Enter: () => this.editor.commands.setHardBreak() };
  },
});

const BLOCK_TAGS = /<(p|h[1-6]|ul|ol|li|blockquote|div|table)\b/i;

function ToolbarButton({
  label,
  shortcut,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  shortcut?: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip content={label} shortcut={shortcut}>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        aria-pressed={active}
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClick}
        className={cn("max-sm:size-9", active && "bg-surface-3 text-foreground")}
      >
        {children}
      </Button>
    </Tooltip>
  );
}

function LinkButton({ editor }: { editor: Editor }) {
  const [open, setOpen] = React.useState(false);
  const pickFile = usePickLinkFile();
  const active = editor.isActive("link");
  const current = (editor.getAttributes("link").href as string | undefined) ?? "";

  // Fichier de la médiathèque (PDF…) : le lien s'applique à la sélection gardée avant l'ouverture de la médiathèque ;
  // sans texte sélectionné, le nom du fichier est inséré comme texte du lien.
  const linkFile = async () => {
    const { from, to } = editor.state.selection;
    setOpen(false);
    const picked = await pickFile(current || null);
    if (!picked) return;
    const chain = editor.chain().focus().setTextSelection({ from, to });
    if (from === to && !active) {
      const name = linkTarget(picked);
      chain.insertContent({ type: "text", text: name, marks: [{ type: "link", attrs: { href: picked } }] }).run();
    } else {
      chain.extendMarkRange("link").setLink(linkAttributes(picked, editor.getAttributes("link"))).run();
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip content={t("richtext.link")} shortcut="⌘K">
        <PopoverTrigger asChild>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t("richtext.link")} aria-pressed={active} className={cn("max-sm:size-9", active && "bg-surface-3 text-foreground")}>
            <Link2 />
          </Button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent align="start" className="w-80">
        {open && (
          <LinkForm
            initial={current}
            onApply={(href) => {
              editor.chain().focus().extendMarkRange("link").setLink(linkAttributes(href, editor.getAttributes("link"))).run();
              setOpen(false);
            }}
            onRemove={
              active
                ? () => {
                    editor.chain().focus().extendMarkRange("link").unsetLink().run();
                    setOpen(false);
                  }
                : undefined
            }
            onPickFile={linkFile}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

function Toolbar({ editor, inline }: { editor: Editor; inline: boolean }) {
  // Re-rendu à chaque transaction pour refléter l'état actif des boutons.
  const [, force] = React.useReducer((x: number) => x + 1, 0);
  React.useEffect(() => {
    editor.on("transaction", force);
    return () => {
      editor.off("transaction", force);
    };
  }, [editor]);

  return (
    <div role="toolbar" aria-label="Mise en forme" className="flex flex-wrap items-center gap-0.5 border-b border-border px-1.5 py-1">
      <ToolbarButton label={t("richtext.bold")} shortcut="⌘B" active={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()}>
        <Bold />
      </ToolbarButton>
      <ToolbarButton label={t("richtext.italic")} shortcut="⌘I" active={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()}>
        <Italic />
      </ToolbarButton>
      <LinkButton editor={editor} />
      {inline ? (
        <ToolbarButton label={t("richtext.hardBreak")} shortcut="↵" onClick={() => editor.chain().focus().setHardBreak().run()}>
          <CornerDownLeft />
        </ToolbarButton>
      ) : (
        <>
          <Separator orientation="vertical" className="mx-1 h-4" />
          <ToolbarButton label={t("richtext.heading2")} active={editor.isActive("heading", { level: 2 })} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>
            <Heading2 />
          </ToolbarButton>
          <ToolbarButton label={t("richtext.heading3")} active={editor.isActive("heading", { level: 3 })} onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}>
            <Heading3 />
          </ToolbarButton>
          <ToolbarButton label={t("richtext.bulletList")} active={editor.isActive("bulletList")} onClick={() => editor.chain().focus().toggleBulletList().run()}>
            <List />
          </ToolbarButton>
          <ToolbarButton label={t("richtext.orderedList")} active={editor.isActive("orderedList")} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
            <ListOrdered />
          </ToolbarButton>
          <ToolbarButton label={t("richtext.quote")} active={editor.isActive("blockquote")} onClick={() => editor.chain().focus().toggleBlockquote().run()}>
            <Quote />
          </ToolbarButton>
        </>
      )}
      <div className="ml-auto flex items-center gap-0.5 max-sm:hidden">
        <ToolbarButton label={t("richtext.undo")} shortcut="⌘Z" disabled={!editor.can().undo()} onClick={() => editor.chain().focus().undo().run()}>
          <Undo2 />
        </ToolbarButton>
        <ToolbarButton label={t("richtext.redo")} shortcut="⇧⌘Z" disabled={!editor.can().redo()} onClick={() => editor.chain().focus().redo().run()}>
          <Redo2 />
        </ToolbarButton>
      </div>
    </div>
  );
}

export function RichTextField({ field, path, value, label }: { field: FieldDef; path: Path; value: unknown; label?: React.ReactNode }) {
  const { onChange, onBlur, errorFor, readOnly, dir } = useEditor();
  if (field.type !== "richtext") throw new Error("RichTextField attend un champ richtext");
  const id = fieldId(path);
  const error = errorFor(path);
  const text = typeof value === "string" ? value : "";
  const markdown = field.format === "markdown";
  // Mode « en ligne » : explicite dans la config, ou déduit d'une valeur existante sans balise de bloc.
  const [inline] = React.useState(() => !markdown && (field.inline ?? (text.trim() !== "" && !BLOCK_TAGS.test(text))));
  const lastEmitted = React.useRef(text);
  const initialText = React.useRef(text);
  const locked = readOnly || field.readonly;

  const editor = useTiptap({
    immediatelyRender: false,
    editable: !locked,
    extensions: [
      ...(inline ? [InlineDocument, EnterAsHardBreak] : []),
      StarterKit.configure({
        ...(inline
          ? { document: false, paragraph: false, heading: false, bulletList: false, orderedList: false, listItem: false, blockquote: false }
          : { heading: { levels: [2, 3] } }),
        code: false,
        codeBlock: false,
        horizontalRule: false,
        strike: false,
        underline: false,
        link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: null, target: null, class: null } },
      }),
      ...(inline ? [] : [Placeholder.configure({ placeholder: field.placeholder ?? "Écrivez ici…" })]),
      ...(markdown ? [Markdown] : [SiteSpan, Small, LinkDataAttributes]),
    ],
    content: text,
    ...(markdown ? { contentType: "markdown" as const } : {}),
    editorProps: {
      attributes: {
        class: cn("rich-text min-h-[88px] px-3.5 py-3", inline && "min-h-[44px]"),
        id,
        dir,
        role: "textbox",
        "aria-multiline": "true",
        "aria-labelledby": `${id}-label`,
        ...(error ? { "aria-invalid": "true", "aria-describedby": `${id}-error` } : {}),
      },
    },
    onUpdate: ({ editor, transaction }) => {
      if (!transaction.docChanged) return;
      let next = markdown ? editor.getMarkdown() : editor.isEmpty ? "" : editor.getHTML();
      // En ligne, Tiptap ajoute un saut de ligne final à la lecture : on ne l'écrit pas s'il n'existait pas.
      if (inline && !TRAILING_BREAK.test(initialText.current)) next = next.replace(TRAILING_BREAK, "");
      lastEmitted.current = next;
      onChange(path, next);
    },
    onBlur: () => onBlur(path),
  });

  // Valeur changée de l'extérieur (brouillon restauré, conflit, annulation).
  React.useEffect(() => {
    if (!editor || text === lastEmitted.current) return;
    lastEmitted.current = text;
    editor.commands.setContent(text, { emitUpdate: false, ...(markdown ? { contentType: "markdown" as const } : {}) });
  }, [editor, text, markdown]);

  React.useEffect(() => {
    editor?.setEditable(!locked);
  }, [editor, locked]);

  const counter = field.max !== undefined ? { value: visibleLength(text, !markdown), limit: field.max } : undefined;

  return (
    <Field id={id} asGroup label={label ?? field.label} description={field.description} error={error} required={field.required} readOnly={field.readonly} counter={counter}>
      <div
        className={cn(
          "overflow-hidden rounded-md border border-input bg-surface shadow-xs transition-[border-color,box-shadow] duration-150",
          "focus-within:border-[color-mix(in_oklab,var(--accent)_65%,transparent)] focus-within:shadow-focus hover:border-border-strong",
          error && "border-danger",
          locked && "bg-surface-2",
        )}
        // Clic dans la marge du cadre : le curseur va dans le texte. Pas depuis la barre d'outils, la liste des liens ni
        // leurs fenêtres (rendues ailleurs dans le DOM mais remontées ici par React) : elles fermeraient aussitôt.
        onClick={(e) => {
          const target = e.target as HTMLElement;
          if (!e.currentTarget.contains(target) || target.closest("[role=toolbar],[data-rich-links]")) return;
          editor?.commands.focus();
        }}
      >
        {editor && !locked && <Toolbar editor={editor} inline={inline} />}
        {editor ? <EditorContent editor={editor} /> : <div className="min-h-[88px] px-3.5 py-3 text-sm text-subtle">{t("common.loading")}</div>}
        {editor && <LinkList editor={editor} locked={locked} />}
      </div>
    </Field>
  );
}
