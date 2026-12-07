"use client";

import * as React from "react";
import type { Field } from "@/lib/config/schema";
import type { Path } from "@/lib/content/document";
import type { Values } from "@/lib/content/values";
import { collectTargets, matchOutline } from "@/lib/preview/match";
import { markdownToHtml } from "@/lib/preview/markdown";
import {
  PREVIEW_CHANNEL,
  type Binding,
  type BridgeMessage,
  type EditorMessage,
  type ItemCrumb,
  type ListInfo,
  type StructureOp,
  type TreeItem,
} from "@/lib/preview/protocol";
import { getIn } from "../form-state";
import { itemTitle } from "../fields/composite-fields";
import { describePath } from "./paths";
import { splitDotted, styleItem } from "./style";
import { t } from "@/lib/i18n";

export type PreviewStatus = "loading" | "ready" | "missing" | "timeout" | "unreachable";

type Outgoing = EditorMessage extends infer M ? (M extends EditorMessage ? Omit<M, "channel"> : never) : never;

const TIMEOUT = 25_000;

/**
 * Texte riche modifié dans la page : la page montre l'intérieur de l'élément (ex. le <p> de l'aperçu contient
 * directement le texte). Si le champ était un seul élément de même balise, on le remet autour.
 */
function rewrap(current: string, inner: string, tag: string): string {
  const clean = inner.replace(/\sdata-triaina-edit(="")?/g, "").replace(/\scontenteditable="[^"]*"/g, "");
  if (!current || !tag || typeof DOMParser === "undefined") return clean;
  const body = new DOMParser().parseFromString(`<body>${current}</body>`, "text/html").body;
  const only = body.childNodes.length === 1 ? body.firstElementChild : null;
  if (!only || only.tagName.toLowerCase() !== tag) return clean;
  only.innerHTML = clean;
  return only.outerHTML;
}

/**
 * Dialogue avec la page du site affichée dans l'iframe d'aperçu :
 * repérage des champs à la réception de la description de la page, envoi des
 * valeurs pendant la frappe, sélection dans les deux sens.
 */
export function usePreviewBridge({
  frameRef,
  prefix,
  fields,
  base,
  values,
  frameKey,
  seasonIds,
  onPick,
  onPickItem,
  onMulti,
  onDropFile,
  onNavigate,
  onEdit,
  onCopy,
  onPaste,
  onSave,
  onHistory,
  canEdit,
  lists,
  onItem,
  onStructureFailed,
  onOffset,
  onOffsetRefused,
  onStyle,
  canStyle = false,
  freeMove = false,
}: {
  frameRef: React.RefObject<HTMLIFrameElement | null>;
  prefix: string;
  fields: Field[];
  /** Valeurs enregistrées : ce que la page affiche au chargement. */
  base: Values;
  /** Valeurs en cours de modification : envoyées à la page. */
  values: Values;
  /** Change à chaque (re)chargement de l'iframe. */
  frameKey: string;
  /** Saisons du contenu : leurs identifiants préfixent les repères de la page (« ete.hero.image »). */
  seasonIds?: string[];
  /** Zone cliquée dans la page ; chain : blocs qui la contiennent (fil d'Ariane). */
  onPick: (path: Path, chain: ItemCrumb[]) => void;
  /** Bloc entier sélectionné dans la page (clic dans son vide, Échap). */
  onPickItem?: (item: string, chain: ItemCrumb[]) => void;
  /** Sélection multiple (⌘/Ctrl ou ⇧ + clic) : zones (chemin du champ) et blocs (chemin d'élément) ; vide = terminée. */
  onMulti?: (picks: Array<{ path: Path } | { item: string }>) => void;
  /** Fichier de l'ordinateur déposé sur une image de la page. */
  onDropFile?: (path: Path, file: File) => void;
  /** Lien cliqué dans la page : chemin dans le site, ou null (autre site), et texte du lien. */
  /** direct : la personne a demandé à ouvrir la page (pastille « Ouvrir la page », ⌘/Ctrl + clic), sans confirmation. */
  onNavigate: (path: string | null, label: string, direct: boolean) => void;
  /** Texte modifié directement dans la page (double-clic) : valeur prête pour le champ. */
  onEdit?: (path: Path, value: string) => void;
  /** ⌘C / ⌘V sur une zone de la page. */
  onCopy?: (path: Path) => void;
  onPaste?: (path: Path) => void;
  /** ⌘S dans la page. */
  onSave?: () => void;
  /** ⌘Z / ⇧⌘Z dans la page. */
  onHistory?: (direction: "undo" | "redo") => void;
  /** Champs modifiables directement dans la page (pas les champs en lecture seule, ni le Markdown). */
  canEdit?: (path: Path) => boolean;
  /** Listes modifiables depuis la page (dupliquer, déplacer, supprimer), calculées sur les valeurs affichées. */
  lists?: () => Record<string, ListInfo>;
  /** Barre d'outils d'un élément de liste. */
  onItem?: (request: { action: "duplicate" | "remove" | "move"; item: string; list?: string; index?: number }) => void;
  onStructureFailed?: () => void;
  /** Position libre (data-triaina-offset) : élément posé à x, y px de sa place normale. */
  onOffset?: (path: Path, x: number, y: number) => void;
  onOffsetRefused?: () => void;
  /** Style réglé dans la page (poignée de taille) : sous-champ `name` du style `path`. */
  onStyle?: (path: Path, name: string, value: number) => void;
  /** Droit d'écrire : poignée de taille affichée sur les éléments stylés. */
  canStyle?: boolean;
  /** Position libre permise (vue ordinateur, droit d'écrire). */
  freeMove?: boolean;
}) {
  const [status, setStatus] = React.useState<PreviewStatus>("loading");
  // Site injoignable à son adresse d'aperçu : adresse et code HTTP (0 : pas de réponse).
  const [unreachable, setUnreachable] = React.useState<{ address: string; code: number; source?: "config" | "settings" } | null>(null);
  const [bindings, setBindings] = React.useState<Binding[]>([]);
  const [unmatched, setUnmatched] = React.useState<Path[]>([]);
  const [tree, setTree] = React.useState<TreeItem[]>([]);

  const baseRef = React.useRef(base);
  baseRef.current = base;
  const valuesRef = React.useRef(values);
  valuesRef.current = values;
  const onPickRef = React.useRef(onPick);
  onPickRef.current = onPick;
  const onNavigateRef = React.useRef(onNavigate);
  onNavigateRef.current = onNavigate;
  const actionsRef = React.useRef({ onEdit, onCopy, onPaste, onSave, onHistory, canEdit, lists, onItem, onStructureFailed, onOffset, onOffsetRefused, onStyle, onPickItem, onMulti, onDropFile });
  actionsRef.current = { onEdit, onCopy, onPaste, onSave, onHistory, canEdit, lists, onItem, onStructureFailed, onOffset, onOffsetRefused, onStyle, onPickItem, onMulti, onDropFile };
  // Styles réglables trouvés dans la page (data-triaina-style), et derniers styles envoyés.
  const stylePaths = React.useRef<string[]>([]);
  // Élément de la page → style qui le concerne ; dernière sélection faite dans la page et son style.
  const nodeStyles = React.useRef(new Map<number, string>());
  const pickedStyle = React.useRef<{ key: string; sty: string } | null>(null);
  const sentStyles = React.useRef(new Map<string, string>());
  // Champs de position libre trouvés dans la page (data-triaina-offset), et dernières positions envoyées.
  const offsetPaths = React.useRef<string[]>([]);
  const sentOffsets = React.useRef(new Map<string, string>());
  // Élément de la page → position libre qui le concerne (la sienne ou celle de son plus proche ancêtre).
  const nodeOffsets = React.useRef(new Map<number, string>());
  // Après une opération de structure, la page montre les valeurs EN COURS (pas celles enregistrées) :
  // les liaisons se recalculent sur elles. Remis à zéro à chaque chargement de l'iframe.
  const matchCurrent = React.useRef(false);
  const bindingsRef = React.useRef<Binding[]>([]);
  const sent = React.useRef(new Map<number, string>());
  const markdown = React.useRef(new Set<string>());

  const post = React.useCallback(
    (message: Outgoing) => frameRef.current?.contentWindow?.postMessage({ ...message, channel: PREVIEW_CHANNEL }, "*"),
    [frameRef],
  );

  const valueFor = React.useCallback(
    (binding: Binding, source: Values) => {
      const raw = getIn(source, binding.path);
      const text = typeof raw === "string" ? raw : raw === null || raw === undefined ? "" : String(raw);
      if (binding.mode === "src") {
        if (!text.startsWith("/")) return text;
        try {
          return `${prefix}${encodeURI(decodeURI(text))}`;
        } catch {
          return `${prefix}${text}`;
        }
      }
      if (binding.mode === "html" && markdown.current.has(binding.path.join("."))) return markdownToHtml(text);
      return text;
    },
    [prefix],
  );

  const labelFor = React.useCallback(
    (path: Path) => {
      const described = describePath(fields, path);
      if (!described) return "";
      const { field, group } = described;
      if (!group) return field.label;
      return itemTitle(group.list, getIn(valuesRef.current, group.path), group.index);
    },
    [fields],
  );

  // Nouveau chargement : on repart de zéro, avec un délai de garde.
  React.useEffect(() => {
    setStatus("loading");
    setBindings([]);
    setUnmatched([]);
    setTree([]);
    bindingsRef.current = [];
    matchCurrent.current = false;
    const timer = setTimeout(() => setStatus((s) => (s === "loading" ? "timeout" : s)), TIMEOUT);
    return () => clearTimeout(timer);
  }, [frameKey]);

  React.useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      // L'iframe est isolée (origine « null ») : on vérifie la fenêtre émettrice, pas l'origine.
      if (!frameRef.current || event.source !== frameRef.current.contentWindow) return;
      const message = event.data as BridgeMessage;
      if (!message || message.channel !== PREVIEW_CHANNEL) return;

      if (message.type === "outline") {
        if (message.unreachable && typeof message.unreachable.address === "string") {
          const source = message.unreachable.source === "settings" ? "settings" : "config";
          setUnreachable({ address: message.unreachable.address, code: Number(message.unreachable.code) || 0, source });
          setStatus("unreachable");
          return;
        }
        if (message.status && message.status >= 400) {
          setStatus("missing");
          return;
        }
        const reference = matchCurrent.current ? valuesRef.current : baseRef.current;
        const targets = collectTargets(fields, reference);
        markdown.current = new Set(targets.filter((t) => t.markdown).map((t) => t.path.join(".")));
        const result = matchOutline(message.nodes, targets, { prefix, values: reference, seasonIds });
        bindingsRef.current = result.bindings;
        offsetPaths.current = [...new Set(message.nodes.map((node) => node.off).filter((off): off is string => typeof off === "string"))];
        sentOffsets.current = new Map();
        stylePaths.current = [...new Set(message.nodes.map((node) => node.sty).filter((sty): sty is string => typeof sty === "string"))];
        sentStyles.current = new Map();
        nodeStyles.current = new Map(message.nodes.filter((node) => typeof node.styIn === "string").map((node) => [node.i, node.styIn as string]));
        nodeOffsets.current = new Map(
          message.nodes.filter((node) => typeof node.offIn === "string").map((node) => [node.i, node.offIn as string]),
        );
        const canEditPath = actionsRef.current.canEdit;
        post({
          type: "bind",
          items: result.bindings.map((b, id) => ({
            id,
            el: b.el,
            mode: b.mode,
            attr: b.attr,
            label: labelFor(b.path),
            editable: (b.mode === "text" || b.mode === "html") && !markdown.current.has(b.path.join(".")) && (canEditPath ? canEditPath(b.path) : false),
          })),
          editHint: t("visual.editHint"),
          lists: actionsRef.current.lists?.() ?? {},
        });
        // Toutes les valeurs partent vers la page : le site généré peut dater d'avant le dernier
        // enregistrement (ex. dossier site/ reconstruit par l'hébergeur sans être recommité).
        const all = result.bindings.map((b, id) => ({ id, value: valueFor(b, valuesRef.current) }));
        sent.current = new Map(all.map((item) => [item.id, item.value]));
        if (all.length) post({ type: "set", items: all });
        setBindings(result.bindings);
        setUnmatched(result.unmatched);
        setStatus("ready");
      } else if (message.type === "select") {
        const found = bindingsRef.current.filter((b) => b.el === message.el);
        const binding = found.find((b) => b.mode !== "attr") ?? found[0];
        const sty = typeof message.sty === "string" && stylePaths.current.includes(message.sty) ? message.sty : null;
        if (binding) {
          pickedStyle.current = sty ? { key: binding.path.join("."), sty } : null;
          onPickRef.current(binding.path, crumbs(message.chain));
        }
      } else if (message.type === "select-item") {
        const sty = typeof message.sty === "string" && stylePaths.current.includes(message.sty) ? message.sty : null;
        if (typeof message.item === "string" && message.item.length < 300) {
          pickedStyle.current = sty ? { key: message.item, sty } : null;
          actionsRef.current.onPickItem?.(message.item, crumbs(message.chain));
        }
      } else if (message.type === "multi") {
        if (!Array.isArray(message.items)) return;
        const picks: Array<{ path: Path } | { item: string }> = [];
        for (const pick of message.items.slice(0, 30) as unknown[]) {
          if (!pick || typeof pick !== "object") continue;
          const { el, item } = pick as { el?: unknown; item?: unknown };
          if (typeof el === "number") {
            const found = bindingsRef.current.filter((b) => b.el === el);
            const binding = found.find((b) => b.mode !== "attr") ?? found[0];
            if (binding) picks.push({ path: binding.path });
          } else if (typeof item === "string" && item.length < 300) picks.push({ item });
        }
        actionsRef.current.onMulti?.(picks);
      } else if (message.type === "drop-file") {
        // Seule une image de la page reliée à un champ peut recevoir le fichier.
        const binding = bindingsRef.current.find((b) => b.el === message.el && b.mode === "src");
        if (binding && message.file instanceof File) actionsRef.current.onDropFile?.(binding.path, message.file);
      } else if (message.type === "tree") {
        setTree(Array.isArray(message.items) ? message.items.filter(isTreeItem).slice(0, 600) : []);
      } else if (message.type === "edit") {
        const binding = bindingsRef.current[message.id];
        if (!binding || typeof message.value !== "string" || message.value.length > 20_000) return;
        // Valeur venue de la page : on la retient comme « déjà affichée » (pas de renvoi vers la page).
        const current = getIn(valuesRef.current, binding.path);
        const value = binding.mode === "html" ? rewrap(typeof current === "string" ? current : "", message.value, String(message.tag ?? "")) : message.value;
        sent.current.set(message.id, binding.mode === "html" ? message.value : value);
        actionsRef.current.onEdit?.(binding.path, value);
      } else if (message.type === "copy" || message.type === "paste") {
        const found = bindingsRef.current.filter((b) => b.el === message.el);
        const binding = found.find((b) => b.mode !== "attr") ?? found[0];
        if (binding) (message.type === "copy" ? actionsRef.current.onCopy : actionsRef.current.onPaste)?.(binding.path);
      } else if (message.type === "save") {
        actionsRef.current.onSave?.();
      } else if (message.type === "undo" || message.type === "redo") {
        actionsRef.current.onHistory?.(message.type);
      } else if (message.type === "item") {
        if (typeof message.item !== "string" || !["duplicate", "remove", "move"].includes(message.action)) return;
        actionsRef.current.onItem?.({
          action: message.action,
          item: message.item,
          list: typeof message.list === "string" ? message.list : undefined,
          index: typeof message.index === "number" && Number.isInteger(message.index) && message.index >= 0 ? message.index : undefined,
        });
      } else if (message.type === "structure-failed") {
        actionsRef.current.onStructureFailed?.();
      } else if (message.type === "offset") {
        if (typeof message.path !== "string" || !offsetPaths.current.includes(message.path)) return;
        const x = Number(message.x);
        const y = Number(message.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        sentOffsets.current.set(message.path, `${x},${y}`);
        actionsRef.current.onOffset?.(message.path.split(".").map((part) => (/^\d+$/.test(part) ? Number(part) : part)), x, y);
      } else if (message.type === "style") {
        if (typeof message.path !== "string" || !stylePaths.current.includes(message.path) || typeof message.name !== "string") return;
        const value = Number(message.value);
        if (!Number.isFinite(value)) return;
        actionsRef.current.onStyle?.(splitDotted(message.path), message.name, value);
      } else if (message.type === "offset-refused") {
        actionsRef.current.onOffsetRefused?.();
      } else if (message.type === "navigate") {
        onNavigateRef.current(typeof message.path === "string" ? message.path : null, typeof message.label === "string" ? message.label.slice(0, 80) : "", message.direct === true);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [fields, prefix, seasonIds, post, labelFor, valueFor, frameRef]);

  // La page peut se décrire avant que l'éditeur écoute (iframe chargée pendant l'hydratation de React) : tant que
  // l'aperçu n'est pas relié, on lui redemande sa description (sans effet si la page n'est pas encore là).
  React.useEffect(() => {
    if (status !== "loading") return;
    post({ type: "rescan" });
    const timer = setInterval(() => post({ type: "rescan" }), 1500);
    return () => clearInterval(timer);
  }, [status, frameKey, post]);

  // Mode de la page (position libre permise ou non).
  React.useEffect(() => {
    if (status === "ready") post({ type: "mode", freeMove });
  }, [status, freeMove, post]);

  // Positions libres : la page applique celles du contenu en cours (après une annulation, une saisie…).
  React.useEffect(() => {
    if (status !== "ready" || !offsetPaths.current.length) return;
    const items: Array<{ path: string; x: number; y: number }> = [];
    for (const path of offsetPaths.current) {
      const value = getIn(values, path.split(".").map((part) => (/^\d+$/.test(part) ? Number(part) : part)));
      const record = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
      const x = Number(record.x) || 0;
      const y = Number(record.y) || 0;
      if (sentOffsets.current.get(path) !== `${x},${y}`) {
        sentOffsets.current.set(path, `${x},${y}`);
        items.push({ path, x, y });
      }
    }
    if (items.length) post({ type: "offsets", items });
  }, [values, status, post]);

  // Styles réglables : la page pose les variables du contenu en cours (curseurs, Annuler, saison…).
  React.useEffect(() => {
    if (status !== "ready" || !stylePaths.current.length) return;
    const items = [];
    for (const path of stylePaths.current) {
      const item = styleItem(fields, values, path, canStyle);
      if (!item) continue;
      const signature = JSON.stringify(item);
      if (sentStyles.current.get(path) === signature) continue;
      sentStyles.current.set(path, signature);
      items.push(item);
    }
    if (items.length) post({ type: "styles", items });
  }, [values, status, post, fields, canStyle]);

  // Pendant la frappe : seules les valeurs modifiées partent vers la page.
  React.useEffect(() => {
    if (status !== "ready") return;
    const items: Array<{ id: number; value: string }> = [];
    bindingsRef.current.forEach((binding, id) => {
      const value = valueFor(binding, values);
      if (sent.current.get(id) !== value) {
        sent.current.set(id, value);
        items.push({ id, value });
      }
    });
    if (items.length) post({ type: "set", items });
  }, [values, status, post, valueFor]);

  /** Premier élément de la page lié à ce champ. */
  const elementFor = React.useCallback((path: Path) => {
    const key = path.join(".");
    const found = bindingsRef.current.filter((b) => b.path.join(".") === key);
    return (found.find((b) => b.mode !== "attr") ?? found[0])?.el ?? null;
  }, []);

  const select = React.useCallback(
    (path: Path | null, scroll: boolean, align?: "center" | "top") => post({ type: "select", el: path ? elementFor(path) : null, scroll, align }),
    [post, elementFor],
  );

  /** Sélectionne un bloc entier de la page (élément de liste « sections.2 »). */
  const selectItem = React.useCallback((item: string | null, scroll = true) => post({ type: "select-item", item, scroll }), [post]);

  const showOutlines = React.useCallback((visible: boolean) => post({ type: "outlines", visible }), [post]);

  /** Rejoue une opération de structure sur la page (le contenu a déjà été modifié). */
  const structure = React.useCallback(
    (op: StructureOp) => {
      matchCurrent.current = true;
      post({ type: "structure", ...op } as Outgoing);
    },
    [post],
  );

  /** Position libre de l'élément de la page relié au champ `path` (la sienne ou celle de l'élément qui le contient). */
  const offsetFor = React.useCallback((path: Path) => {
    const key = path.join(".");
    for (const binding of bindingsRef.current) {
      if (binding.path.join(".") !== key) continue;
      const found = nodeOffsets.current.get(binding.el);
      if (found && offsetPaths.current.includes(found)) return found;
    }
    return null;
  }, []);

  /** Style réglable à montrer pour la sélection `path` : celui de la sélection faite dans la page, sinon celui de l'élément relié. */
  const styleFor = React.useCallback((path: Path) => {
    const key = path.join(".");
    if (pickedStyle.current?.key === key) return pickedStyle.current.sty;
    for (const binding of bindingsRef.current) {
      if (binding.path.join(".") !== key) continue;
      const found = nodeStyles.current.get(binding.el);
      if (found && stylePaths.current.includes(found)) return found;
    }
    return null;
  }, []);

  return { status, unreachable, bindings, unmatched, tree, select, selectItem, elementFor, showOutlines, structure, offsetFor, styleFor };
}

/** Fil d'Ariane reçu de la page (données non fiables : formes vérifiées, longueurs bornées). */
function crumbs(chain: unknown): ItemCrumb[] {
  if (!Array.isArray(chain)) return [];
  return chain
    .filter((c): c is ItemCrumb => Boolean(c) && typeof c.item === "string" && c.item.length < 300 && typeof c.label === "string")
    .slice(0, 12)
    .map((c) => ({ item: c.item, label: c.label.slice(0, 80) }));
}

function isTreeItem(value: unknown): value is TreeItem {
  const v = value as TreeItem;
  return Boolean(v) && typeof v.item === "string" && v.item.length < 300 && typeof v.label === "string" && typeof v.depth === "number" && (v.parent === null || typeof v.parent === "string");
}
