"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUpRight, ChevronDown, Eye, History, ListChecks, Lock, Monitor, MoreHorizontal, Rows3, ScanEye, SearchCheck, Smartphone, Tablet, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import type { ContentEntry, Field as FieldDef, SeasonsConfig, SiteConfig } from "@/lib/config/schema";
import { expandSeasonFields } from "@/lib/seasons/fields";
import { independentPagePath, seasonPreviewSrc } from "@/lib/seasons/preview";
import { seasonalPage } from "@/lib/seasons/variants";
import type { Path } from "@/lib/content/document";
import { countChanges, deepEqual, stripInternal, type Values } from "@/lib/content/values";
import { validateValues } from "@/lib/content/validate";
import { mergeThreeWay } from "@/lib/content/merge3";
import { directionFor, fillLabel, stripTags } from "@/lib/content/text";
import { mediaSrc } from "@/lib/media-src";
import { entryHref } from "@/lib/routes";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { SaveBar, type SaveState } from "@/components/app/save-bar";
import { PageHeader } from "@/components/app/page-header";
import { useDeployStatus } from "@/features/shell/deploy-status";
import { MediaPickerDialog } from "@/features/media/media-picker";
import { deleteEntryAction, saveDocumentAction } from "@/server/actions/content";
import { resolvePreviewLinkAction } from "@/server/actions/preview";
import { startNavigationProgress } from "@/components/app/navigation-progress";
import type { DocumentPayload } from "@/server/services/content";
import { cn } from "@/lib/utils";
import { useMediaQuery } from "@/lib/use-media-query";
import { formatRelative, t } from "@/lib/i18n";
import { EditorProvider, fieldId, type EditorContextValue, type MediaPickerRequest } from "./editor-context";
import { FieldRenderer } from "./fields/field-renderer";
import { ObjectMasking, SeasonBar } from "./fields/layer-decor";
import { useLayering } from "./use-layering";
import { deleteIn, findField, getIn, pathKey, reindexOrigins, setIn, withKeys } from "./form-state";
import { copyAt, planPaste, readClip, writeClip, type ClipEntry } from "./visual/clipboard";
import { describePath } from "./visual/paths";
import { shownFields } from "@/lib/config/when";
import { editableLists, parseItemPath, planItem, type ItemPlan } from "./visual/structure";
import { StructurePanel } from "./visual/structure-panel";
import { useMediaUpload } from "@/features/media/use-upload";
import type { ItemCrumb } from "@/lib/preview/protocol";
import { itemTitle } from "./fields/composite-fields";
import { ConflictDialog, type ConflictState } from "./conflict-dialog";
import { ErrorListDialog, splitKey } from "./error-list-dialog";
import { initialUndo, recordChange, redoStep, undoStep, type UndoEntry } from "./undo-history";
import { splitDotted, styleField, styleValue } from "./visual/style";
import { EditorPanel, type PreviewData } from "./editor-panel";
import { clearDraft, draftKey, readDraft, useAutoDraft, useSaveShortcut, useUnsavedGuard, type Draft } from "./use-editor-guards";
import { PreviewCanvas, type Device } from "./visual/preview-canvas";
import { PromoteMenu } from "./promote-menu";
import { Inspector } from "./visual/inspector";
import { usePreviewBridge } from "./visual/use-preview-bridge";
import { useAssistantDocument, type AssistantDocument } from "@/features/assistant/assistant-context";
import { applyOperations } from "@/lib/assistant/proposals";
import { usePreviewToken, type PagePreview } from "./visual/use-preview-token";
import { groupKey } from "./visual/paths";

export type EditorProps = {
  siteSlug: string;
  siteName: string;
  /** Adresse pour « Voir la page » (prévisualisation si elle existe). */
  siteUrl: string | null;
  /** Adresse canonique pour l'aperçu Google (triaina.config.yml › site.url). */
  seoUrl: string | null;
  entry: ContentEntry;
  media: SiteConfig["media"];
  document: DocumentPayload;
  canDelete: boolean;
  /** Aperçu visuel de la page (null si le site ou le contenu n'en a pas). */
  preview: PagePreview | null;
  /** Bloc « seasons » de la config, pour un contenu saisonnier. */
  seasons?: SeasonsConfig | null;
  /** Saison affichée aujourd'hui sur le site (id), pour signaler un aperçu qui ne montre pas la saison modifiée. */
  seasonNow?: string | null;
};

/** Choix mémorisé dans ce navigateur (mode d'édition, zones visibles). */
function useStoredChoice<T extends string>(key: string, fallback: T, allowed: readonly T[]) {
  const [value, setValue] = React.useState<T>(fallback);
  React.useEffect(() => {
    try {
      const stored = localStorage.getItem(key) as T | null;
      if (stored && allowed.includes(stored)) setValue(stored);
    } catch {
      // Stockage indisponible (navigation privée…) : on garde la valeur par défaut.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const update = React.useCallback(
    (next: T) => {
      setValue(next);
      try {
        localStorage.setItem(key, next);
      } catch {
        // idem
      }
    },
    [key],
  );
  return [value, update] as const;
}

const SEO_NAMES = /^(seo|referencement|référencement|meta|metas|head|metadata|og|social|partage)$/i;
const isSeoLeaf = (field: FieldDef) =>
  field.type === "seo_title" ||
  field.type === "seo_description" ||
  (field.type === "image" && /og|share|partage|social/i.test(field.name)) ||
  (field.type === "json" && /ld|schema|structur|donnees|données/i.test(field.name));

/** Champs de premier niveau qui relèvent du référencement (onglet SEO) : objets « seo »… ou contenant des champs SEO. */
function seoFieldNames(fields: FieldDef[]): Set<string> {
  const names = new Set<string>();
  for (const field of fields) {
    if (field.hidden) continue;
    if (isSeoLeaf(field)) names.add(field.name);
    else if (field.type === "object" && (SEO_NAMES.test(field.name) || field.fields.some(isSeoLeaf))) names.add(field.name);
  }
  return names;
}

/** Titre d'un élément de liste (bouton, carte…) pour les messages du copier-coller. */
function itemTitleSafe(group: NonNullable<ReturnType<typeof describePath>>["group"], values: Values): string {
  if (!group) return "";
  return stripTags(itemTitle(group.list, getIn(values, group.path), group.index));
}

type Section =
  | { kind: "group"; key: string; fields: FieldDef[] }
  | { kind: "object"; key: string; field: Extract<FieldDef, { type: "object" }> }
  | { kind: "list"; key: string; field: Extract<FieldDef, { type: "list" }> };

/** Regroupe les champs de premier niveau en sections : champs simples ensemble, objets et listes à part. */
function buildSections(fields: FieldDef[]): Section[] {
  const sections: Section[] = [];
  let group: FieldDef[] = [];
  const flush = () => {
    if (group.length) sections.push({ kind: "group", key: `g${sections.length}`, fields: group });
    group = [];
  };
  for (const field of fields) {
    if (field.hidden) continue;
    if (field.type === "object") {
      flush();
      sections.push({ kind: "object", key: field.name, field });
    } else if (field.type === "list" && field.item.type === "object") {
      flush();
      sections.push({ kind: "list", key: field.name, field });
    } else group.push(field);
  }
  flush();
  return sections;
}

function SectionCard({
  title,
  description,
  defaultOpen = true,
  children,
  id,
  zonePath,
}: {
  title?: string;
  description?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
  id: string;
  /** Chemin du bloc dans le contenu : un clic sur son titre montre l'élément dans l'aperçu. */
  zonePath?: Path;
}) {
  const [open, setOpen] = React.useState(defaultOpen);
  if (!title) return <section className="space-y-5 rounded-xl border border-border bg-surface p-4 shadow-xs sm:p-5">{children}</section>;
  return (
    <Collapsible open={open} onOpenChange={setOpen} asChild>
      <section aria-labelledby={`${id}-title`} data-zone-path={zonePath ? JSON.stringify(zonePath) : undefined} className="rounded-xl border border-border bg-surface shadow-xs">
        <CollapsibleTrigger
          data-focus-ring
          className="flex w-full items-start gap-3 rounded-xl px-4 py-3.5 text-left focus-ring sm:px-5"
        >
          <span className="min-w-0 flex-1">
            <span id={`${id}-title`} className="block text-base font-semibold tracking-[-0.01em]">
              {title}
            </span>
            {description && <span className="mt-0.5 block text-xs text-muted">{description}</span>}
          </span>
          <ChevronDown className={cn("mt-0.5 size-4 shrink-0 text-subtle transition-transform duration-200", open && "rotate-180")} />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="space-y-5 border-t border-border px-4 pt-4 pb-5 sm:px-5">{children}</div>
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
}

export function DocumentEditor({ siteSlug, siteName, siteUrl, seoUrl, entry, media, document: doc, canDelete, preview: initialPreview, seasons, seasonNow }: EditorProps) {
  const router = useRouter();
  // Jeton d'aperçu court, renouvelé tant que l'écran reste ouvert.
  const pagePreview = usePreviewToken(siteSlug, initialPreview);
  const fields = entry.fields;
  // Contenu saisonnier : le fichier porte le contenu commun ET une couche par saison (voir lib/seasons/fields.ts).
  const dataFields = React.useMemo(() => (seasons && doc.seasonIds ? expandSeasonFields(fields, seasons, doc.seasonIds) : fields), [fields, seasons, doc.seasonIds]);
  const readOnly = !doc.canWrite;
  const storageKey = draftKey(siteSlug, doc.path);

  const [base, setBase] = React.useState<Values>(() => withKeys(doc.values, dataFields));
  const [baseSha, setBaseSha] = React.useState<string | null>(doc.sha);
  const [values, setValues] = React.useState<Values>(base);
  // ——— Historique ⌘Z (voir undo-history.ts) ———
  const undoRef = React.useRef(initialUndo(values));
  // Opération de structure (ou rechargement) liée à la prochaine modification des valeurs.
  const undoMeta = React.useRef<Omit<UndoEntry, "values"> | undefined>(undefined);
  const [, setUndoTick] = React.useState(0);
  const resetUndo = (next: Values) => {
    undoRef.current = initialUndo(next);
    undoMeta.current = undefined;
    setUndoTick((n) => n + 1);
  };
  React.useEffect(() => {
    const next = recordChange(undoRef.current, values, Date.now(), undoMeta.current);
    undoMeta.current = undefined;
    if (next !== undoRef.current) {
      undoRef.current = next;
      setUndoTick((n) => n + 1);
    }
  }, [values]);
  const [touched, setTouched] = React.useState<Set<string>>(new Set());
  const [showAllErrors, setShowAllErrors] = React.useState(false);
  const [serverErrors, setServerErrors] = React.useState<Record<string, string>>({});
  const [errorsOpen, setErrorsOpen] = React.useState(false);
  const [saveState, setSaveState] = React.useState<SaveState>("clean");
  const [commitSha, setCommitSha] = React.useState<string | null>(null);
  const [conflict, setConflict] = React.useState<ConflictState | null>(null);
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const [pendingHref, setPendingHref] = React.useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [panelOpen, setPanelOpen] = React.useState(false);
  const [picker, setPicker] = React.useState<(MediaPickerRequest & { resolve: (v: string | null) => void }) | null>(null);
  const savingRef = React.useRef(false);

  const validation = React.useMemo(() => validateValues(values, dataFields), [values, dataFields]);
  const rawOnChange = React.useCallback((path: Path, value: unknown) => {
    setValues((prev) => setIn(prev, path, value));
    setServerErrors((prev) => {
      const key = pathKey(path);
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const rawOnBlur = React.useCallback((path: Path) => {
    setTouched((prev) => (prev.has(pathKey(path)) ? prev : new Set(prev).add(pathKey(path))));
  }, []);

  const rawErrorFor = React.useCallback(
    (path: Path) => {
      const key = pathKey(path);
      if (serverErrors[key]) return serverErrors[key];
      if (validation.ok) return undefined;
      if (!showAllErrors && !touched.has(key)) return undefined;
      return validation.errors[key];
    },
    [serverErrors, validation, showAllErrors, touched],
  );

  const [mode, setMode] = useStoredChoice("triaina-editor-mode", "visual", ["visual", "form", "seo"] as const);
  // Onglet SEO : seulement si le contenu a des champs de référencement.
  const seoNames = React.useMemo(() => seoFieldNames(fields), [fields]);
  const seoMode = mode === "seo" && seoNames.size > 0;
  // Adresse principale d'une page saisonnière : la saison en cours (défaut) ou le contenu commun (main_page: neutral).
  const mainPage = entry.mainPage ?? seasons?.mainPage ?? "season";

  // ——— Couches : saisons et repli sur la langue par défaut (voir use-layering.ts) ———
  const layers = useLayering({
    dataFields,
    seasons,
    seasonIds: doc.seasonIds,
    fallback: doc.fallback,
    values,
    base,
    setValues,
    rawOnChange,
    rawErrorFor,
    rawOnBlur,
    storageKey: `triaina-season-layer:${storageKey}`,
    // En mode visuel, on ouvre la saison que la page affiche : ses zones correspondent aux champs.
    // En mode formulaire (ou page principale neutre), on ouvre le contenu commun.
    defaultTarget: pagePreview && mode === "visual" && mainPage === "season" ? seasonNow : null,
  });
  const { shown, shownBase, onChange, onBlur, errorFor } = layers;

  // ——— Mode visuel : la page du site à gauche, la zone de texte à droite ———
  const wide = useMediaQuery("(min-width: 1024px)");
  const visual = Boolean(pagePreview) && mode === "visual";
  const [device, setDevice] = React.useState<Device>("desktop");
  const [outlines, setOutlines] = useStoredChoice("triaina-preview-zones", "on", ["on", "off"] as const);
  const [selected, setSelected] = React.useState<Path | null>(null);
  // Fil d'Ariane de la sélection faite dans la page (blocs qui la contiennent), pour la sélection `key`.
  const [pageCrumbs, setPageCrumbs] = React.useState<{ key: string; chain: ItemCrumb[] }>({ key: "", chain: [] });
  const [inspectorOpen, setInspectorOpen] = React.useState(false);
  // Sélection faite dans la page (la main y reste) ou depuis le panneau (le curseur va dans le champ).
  const [pickedInPage, setPickedInPage] = React.useState(false);
  const [reloads, setReloads] = React.useState(0);
  const frameRef = React.useRef<HTMLIFrameElement>(null);
  const dirtyRef = React.useRef(false);
  const [opening, setOpening] = React.useState<string | null>(null);
  // Version saisonnière « indépendante » (option de la saison) : elle a sa propre adresse (ex. /hiver/fr/),
  // c'est cette page que l'aperçu et « Voir la page » montrent. Sinon, la page de la saison passe par `seasons.preview`.
  const seasonPagePath = seasons?.seo && layers.target && pagePreview ? independentPagePath(seasons.independentPath, layers.target, pagePreview.pagePath) : null;
  const isIndependent = layers.layering?.layerValue(["independent"]) === true;
  const independentPath = seasonPagePath && isIndependent ? seasonPagePath : null;
  // Adresse de la version modifiée : la saison en cours s'affiche à l'adresse principale ; les autres saisons
  // (et les versions indépendantes) ont leur propre adresse « /{saison}{url} ».
  const seasonHasOwnAddress = Boolean(seasonPagePath && (isIndependent || layers.target !== seasonNow));
  const previewSrc = (() => {
    if (!pagePreview) return "";
    if (independentPath) {
      let encoded = independentPath;
      try {
        encoded = encodeURI(decodeURI(independentPath));
      } catch {
        // chemin déjà encodé de façon inhabituelle : tel quel
      }
      return `${pagePreview.base}${encoded.replace(/\/+$/, "")}`;
    }
    return layers.target && seasons?.preview ? seasonPreviewSrc(pagePreview.src, seasons.preview, layers.target, doc.locale) : pagePreview.src;
  })();
  // Sans « seasons.preview », l'aperçu montre l'adresse principale : la saison en cours, ou le contenu commun.
  const previewIsOtherSeason = Boolean(visual && layers.target && !seasons?.preview && (mainPage === "neutral" || (seasonNow && layers.target !== seasonNow)));
  // Adresses et canonical (règles partagées avec les sites : lib/seasons/variants.ts › seasonalPage).
  const pageSeo = React.useMemo(() => {
    if (!seasons?.seo || !pagePreview || !doc.seasonIds) return null;
    const options = {
      url: pagePreview.pagePath,
      active: seasonNow ?? null,
      seasonIds: seasons.list.map((season) => season.id),
      defaultDoc: doc.fallback?.values ?? null,
      independentPath: seasons.independentPath,
      mainPage,
    };
    return { main: seasonalPage(values, options), view: layers.target ? seasonalPage(values, { ...options, view: layers.target }) : null };
  }, [seasons, pagePreview, doc.seasonIds, doc.fallback, seasonNow, mainPage, values, layers.target]);
  const frameKey = `${visual ? "visuel" : "formulaire"}|${previewSrc}|${reloads}`;

  // ——— Modification directe dans la page et copier-coller (⌘C / ⌘V) ———
  const saveRef = React.useRef<() => void>(() => {});
  const clipRef = React.useRef<ClipEntry | null>(null);
  const labelOf = (path: Path) => {
    const described = describePath(fields, path);
    if (!described) return "";
    return described.group ? itemTitleSafe(described.group, shown) : described.field.label;
  };
  const copyZone = (path: Path) => {
    const copied = copyAt(fields, shown, path, labelOf(path));
    if (!copied) return;
    const clip = { ...copied, doc: doc.path };
    clipRef.current = clip;
    writeClip(siteSlug, clip);
    toast.success(t("visual.copied", { label: clip.label }));
  };
  const pasteZone = (path: Path) => {
    if (readOnly) return toast.error(t("visual.pasteReadOnly"));
    const clip = clipRef.current ?? readClip(siteSlug);
    if (!clip) return toast(t("visual.clipEmpty"));
    const plan = planPaste(fields, shown, path, clip);
    if (!plan) return toast.error(t("visual.pasteMismatch", { label: clip.label }));
    if (plan.action === "insert") {
      onChange(plan.list, plan.value);
      // Clés internes des éléments de liste (React, réordonnancement) pour le nouvel élément.
      setValues((prev) => withKeys(prev, dataFields));
      // Copié sur cette page : l'aperçu clone son rendu (même forme, même style) ; sinon il apparaîtra à la publication.
      if (clip.item && clip.doc === doc.path) {
        structureDirty.current = true;
        const op = { op: "insert-clone" as const, source: clip.item, list: plan.list.join("."), index: plan.index };
        undoMeta.current = { structure: { op, undo: { op: "remove", item: `${op.list}.${op.index}` } } };
        bridgeRef.current?.structure(op);
        toast.success(t("visual.pasted", { label: clip.label }));
      } else toast.success(t("visual.pastedNew", { label: clip.label }));
    } else {
      onChange(plan.path, plan.value);
      toast.success(t("visual.pasted", { label: clip.label }));
    }
    setSelected(plan.select);
    setInspectorOpen(true);
  };
  // Dupliquer, supprimer, déplacer un élément de liste depuis l'aperçu (barre d'outils, glisser-déposer, ⌘D).
  const structureDirty = React.useRef(false);
  const bridgeRef = React.useRef<{
    structure: (op: ItemPlan["op"]) => void;
    offsetFor: (path: Path) => string | null;
    styleFor: (path: Path) => string | null;
    selectItem: (item: string | null, scroll?: boolean) => void;
    select: (path: Path | null, scroll: boolean, align?: "center" | "top") => void;
  } | null>(null);
  const applyChanges = (changes: ItemPlan["changes"]) => {
    changes.forEach((change) => onChange(change.path, change.value));
    setValues((prev) => withKeys(prev, dataFields));
  };
  // Fenêtre Claude : valeurs en cours du document et application des propositions acceptées (sans enregistrer).
  const assistantRef = React.useRef({ shown, onChange, dataFields });
  assistantRef.current = { shown, onChange, dataFields };
  const selectionKey = selected?.join(".") ?? "";
  const selectionLabel = selected ? labelOf(selected) : "";
  // Sélection multiple faite dans la page (⌘/Ctrl ou ⇧ + clic) : Claude reçoit tous les éléments.
  const [multiPicks, setMultiPicks] = React.useState<Array<{ path: string; label: string }>>([]);
  const assistantDoc = React.useMemo<AssistantDocument>(
    () => ({
      docPath: doc.path,
      title: entry.type === "collection" ? `${entry.label} › ${doc.label}` : doc.label,
      canWrite: !readOnly,
      selection: selectionKey ? { path: selectionKey, label: selectionLabel || selectionKey } : null,
      selections: multiPicks.length > 1 ? multiPicks : [],
      getValues: () => stripInternal(assistantRef.current.shown),
      apply: (operations) => {
        const { shown: current, onChange: change, dataFields: layered } = assistantRef.current;
        const next = applyOperations(current, operations);
        // Ajouts, suppressions ou déplacements de Claude : ⌘Z recharge l'aperçu plutôt que de rejouer chaque opération.
        if (operations.some((op) => op.action !== "modifier")) undoMeta.current = { reload: true };
        next.paths.forEach((path) => change(path, getIn(next.values, path)));
        setValues((prev) => withKeys(prev, layered));
        structureDirty.current = true;
        // L'aperçu rejoue les changements de structure (même logique que la barre d'outils de la page) ; un élément
        // ajouté reprend le rendu d'un voisin, puis reçoit ses valeurs. Sinon, l'aperçu se mettra à jour à la publication.
        let replay: unknown = current;
        for (const op of operations) {
          const list = op.path.slice(0, -1).join(".");
          const index = op.path[op.path.length - 1];
          if (op.action === "supprimer") bridgeRef.current?.structure({ op: "remove", item: op.path.join(".") });
          else if (op.action === "deplacer" && op.to) {
            bridgeRef.current?.structure({ op: "move", item: op.path.join("."), list: op.to.slice(0, -1).join("."), index: op.to[op.to.length - 1] as number });
          } else if (op.action === "ajouter" && typeof index === "number") {
            const items = getIn(replay, op.path.slice(0, -1));
            const count = Array.isArray(items) ? items.length : 0;
            if (count > 0) bridgeRef.current?.structure({ op: "duplicate", source: `${list}.${Math.max(0, Math.min(index, count) - 1)}`, list, index });
          }
          replay = applyOperations(replay, [op]).values;
        }
        setSelected(null);
        setMultiPicks([]);
        bridgeRef.current?.select(null, false);
        return operations.length;
      },
    }),
    [doc.path, doc.label, entry.type, entry.label, readOnly, selectionKey, selectionLabel, multiPicks],
  );
  useAssistantDocument(assistantDoc);
  const onItem = (request: Parameters<typeof planItem>[2]) => {
    if (readOnly) return;
    const plan = planItem(fields, shown, request, labelOf);
    if (!plan) {
      if (request.action === "move") toast.error(t("visual.moveRefused"));
      return;
    }
    undoMeta.current = { structure: { op: plan.op, undo: plan.undo.op } };
    applyChanges(plan.changes);
    structureDirty.current = true;
    bridgeRef.current?.structure(plan.op);
    setSelected(null);
    toast.success(t(`visual.item.${request.action}`, { label: plan.label }), {
      action: {
        label: t("visual.undo"),
        onClick: () => {
          undoMeta.current = { structure: { op: plan.undo.op, undo: plan.op } };
          applyChanges(plan.undo.changes);
          bridgeRef.current?.structure(plan.undo.op);
        },
      },
    });
  };
  // Actions du panneau pour l'élément de liste sélectionné (même chemin que la barre d'outils de la page).
  const selectedItemActions = (() => {
    if (!selected || readOnly) return null;
    const group = describePath(fields, selected)?.group;
    if (!group) return null;
    const listPath = group.path.slice(0, -1);
    const info = editableLists(fields, shown)[listPath.join(".")];
    if (!info) return null;
    const items = getIn(shown, listPath);
    const count = Array.isArray(items) ? items.length : 0;
    const item = group.path.join(".");
    const list = listPath.join(".");
    return {
      onUp: group.index > 0 ? () => onItem({ action: "move", item, list, index: group.index - 1 }) : undefined,
      onDown: group.index < count - 1 ? () => onItem({ action: "move", item, list, index: group.index + 2 }) : undefined,
      onDuplicate: info.dup ? () => onItem({ action: "duplicate", item }) : undefined,
      onRemove: info.remove ? () => onItem({ action: "remove", item }) : undefined,
    };
  })();
  // Position libre de l'élément sélectionné (la sienne, ou celle de l'élément de la page qui le contient) :
  // « Remettre en place ».
  const selectedOffset = (() => {
    if (!selected || readOnly || !bridgeRef.current) return null;
    const found = bridgeRef.current.offsetFor(selected);
    if (!found) return null;
    const path = found.split(".").map((part) => (/^\d+$/.test(part) ? Number(part) : part));
    const value = getIn(shown, path) as { x?: number; y?: number } | undefined;
    return value && (value.x || value.y) ? path : null;
  })();
  // ——— Sélection d'un bloc entier, fil d'Ariane ———
  /** Chemin d'un élément de liste présent dans le contenu affiché (« sections.2 »), sinon null. */
  const itemPathIn = (item: string): Path | null => {
    const path = parseItemPath(item);
    const group = describePath(fields, path)?.group;
    return group && group.path.length === path.length && getIn(shown, path) !== undefined ? path : null;
  };
  const crumbLabel = (crumb: ItemCrumb) => {
    const path = itemPathIn(crumb.item);
    return (path && labelOf(path)) || crumb.label || crumb.item;
  };
  const pickItem = (item: string, chain: ItemCrumb[], fromPage: boolean) => {
    const path = itemPathIn(item);
    if (!path) return false;
    setPickedInPage(fromPage);
    setSelected(path);
    setPageCrumbs({ key: item, chain });
    setInspectorOpen(true);
    if (!fromPage) bridgeRef.current?.selectItem(item, true);
    return true;
  };
  const selectedKey = selected?.join(".") ?? "";
  const selectionCrumbs = (() => {
    if (!selected) return [];
    // Sélection faite dans la page : blocs de la page ; sinon, éléments de liste du chemin (« contenu.2 » › …).
    const chain: ItemCrumb[] =
      pageCrumbs.key === selectedKey
        ? pageCrumbs.chain
        : selected.flatMap((part, k) => (typeof part === "number" ? [{ item: selected.slice(0, k + 1).join("."), label: "" }] : []));
    // L'élément de liste de la sélection est déjà le titre du panneau : le fil s'arrête au bloc qui le contient.
    const own = describePath(fields, selected)?.group?.path.join(".");
    return chain.filter((crumb) => crumb.item !== selectedKey && crumb.item !== own && itemPathIn(crumb.item)).map((crumb) => ({ item: crumb.item, label: crumbLabel(crumb) }));
  })();
  const onCrumb = (item: string) => {
    const index = selectionCrumbs.findIndex((crumb) => crumb.item === item);
    pickItem(item, index >= 0 ? selectionCrumbs.slice(0, index) : [], false);
  };

  // ——— Photo de l'ordinateur déposée sur une image de la page : médiathèque, puis champ remplacé ———
  const { upload: uploadMedia } = useMediaUpload(siteSlug, { maxSizeMb: media?.max_size_mb ?? 10, accept: media?.accept ?? [] });
  const dropImage = async (path: Path, file: File) => {
    if (readOnly) return toast.error(t("visual.dropImageReadOnly"));
    const field = describePath(fields, path)?.field;
    if (!field || field.type !== "image" || field.readonly) return;
    if (!file.type.startsWith("image/")) return toast.error(t("visual.dropImageNotImage"));
    const pending = toast.loading(t("visual.dropImage", { name: file.name.slice(0, 60) }));
    const uploaded = await uploadMedia([file]).finally(() => toast.dismiss(pending));
    const first = uploaded[0];
    if (!first) return;
    onChange(path, first.publicPath);
    setSelected(path);
    toast.success(t("visual.dropImageDone", { label: labelOf(path) || field.label }));
  };

  // Lien cliqué dans la page : la page liée s'ouvre dans l'éditeur sur demande (la personne peut vouloir sélectionner le lien).
  const openLinkedPage = async (path: string) => {
    setOpening(path);
    const result = await resolvePreviewLinkAction(siteSlug, path);
    const href = result.ok ? result.data : null;
    if (!href || href === window.location.pathname) {
      setOpening(null);
      if (!href) toast(t("visual.notEditablePage"), { description: path });
      return;
    }
    if (dirtyRef.current) {
      setOpening(null);
      setPendingHref(href);
    } else {
      startNavigationProgress();
      router.push(href);
    }
  };

  const EDITABLE_TYPES = new Set(["string", "text", "richtext", "email", "seo_title", "seo_description"]);
  const canEditInPage = (path: Path) => {
    if (readOnly) return false;
    const field = describePath(fields, path)?.field;
    return Boolean(field && !field.readonly && EDITABLE_TYPES.has(field.type));
  };

  const bridge = usePreviewBridge({
    onEdit: (path, value) => onChange(path, value),
    onCopy: copyZone,
    onPaste: pasteZone,
    onSave: () => saveRef.current(),
    onHistory: (direction) => historyRef.current(direction),
    canEdit: canEditInPage,
    lists: () => (readOnly ? {} : editableLists(fields, shown)),
    onItem,
    freeMove: !readOnly && wide && device === "desktop",
    onOffset: (path, x, y) => {
      const field = describePath(fields, path)?.field;
      if (!field || field.type !== "object" || !["x", "y"].every((name) => field.fields.some((f) => f.name === name && f.type === "number"))) return;
      const previous = getIn(shown, path);
      onChange(path, { ...(previous && typeof previous === "object" ? (previous as Record<string, unknown>) : {}), x, y });
      toast.success(t("visual.offsetSet"), {
        action: { label: t("visual.undo"), onClick: () => onChange(path, previous ?? { x: 0, y: 0 }) },
      });
    },
    onOffsetRefused: () => toast(t("visual.offsetDesktopOnly")),
    canStyle: !readOnly,
    onStyle: (path, name, value) => {
      if (readOnly) return;
      const next = styleValue(fields, path, name, value);
      if (next === null) return;
      const target = [...path, name];
      const previous = getIn(shown, target);
      onChange(target, next);
      // Largeur / hauteur du cadre : l'unité vient du champ (px ou %).
      const sub = styleField(fields, path)?.fields.find((f) => f.name === name);
      const unit = sub && sub.type === "number" && sub.unit ? ` ${sub.unit}` : "";
      const message =
        name === "largeur" ? t("visual.widthSet", { value: `${next}${unit}` }) : name === "hauteur" ? t("visual.heightSet", { value: `${next}${unit}` }) : t("visual.styleSet", { value: next });
      toast.success(message, {
        action: { label: t("visual.undo"), onClick: () => onChange(target, previous ?? null) },
      });
    },
    onStructureFailed: () => toast(t("visual.structureLater")),
    frameRef,
    prefix: pagePreview?.prefix ?? "",
    fields,
    base: shownBase,
    values: shown,
    frameKey,
    seasonIds: doc.seasonIds,
    onPick: (path, chain) => {
      setMultiPicks((current) => (current.length ? [] : current));
      setPickedInPage(true);
      setSelected(path);
      setPageCrumbs({ key: path.join("."), chain });
      setInspectorOpen(true);
      // Sur mobile, l'élément remonte en haut : le panneau de saisie occupe le bas de l'écran.
      if (!wide) selectInPage(path, true, "top");
    },
    onPickItem: (item, chain) => {
      setMultiPicks((current) => (current.length ? [] : current));
      pickItem(item, chain, true);
    },
    onMulti: (picks) => {
      const list = picks.flatMap((pick) => {
        const path = "path" in pick ? pick.path : itemPathIn(pick.item);
        return path ? [{ path: path.join("."), label: labelOf(path) || path.join(".") }] : [];
      });
      setMultiPicks((current) => (list.length > 1 ? list : current.length ? [] : current));
      // Le panneau montre le dernier élément cliqué.
      const last = picks[picks.length - 1];
      const lastPath = last ? ("path" in last ? last.path : itemPathIn(last.item)) : null;
      if (lastPath && list.length > 1) {
        setPickedInPage(true);
        setSelected(lastPath);
      }
    },
    onDropFile: (path, file) => void dropImage(path, file),
    // Lien cliqué dans la page : une notification propose d'ouvrir la page liée (pas de navigation surprise) ;
    // pastille « Ouvrir la page » ou ⌘/Ctrl + clic : la page s'ouvre directement.
    onNavigate: (path, label, direct) => {
      if (path === null) {
        toast(t("visual.externalLink"));
        return;
      }
      if (direct) {
        void openLinkedPage(path);
        return;
      }
      toast(t("visual.linkTo", { path: label ? `« ${label} » (${path})` : path }), {
        id: "preview-link",
        action: { label: t("visual.openLinked"), onClick: () => void openLinkedPage(path) },
      });
    },
  });
  const { status: previewStatus, showOutlines, select: selectInPage } = bridge;
  bridgeRef.current = bridge;
  React.useEffect(() => {
    if (previewStatus === "ready") showOutlines(outlines === "on");
  }, [previewStatus, outlines, showOutlines]);

  React.useEffect(() => setOpening(null), [doc.path]);

  // Zones de la page dans l'ordre de lecture, regroupées par élément de liste (précédent / suivant).
  const zones = React.useMemo(() => {
    const first = new Map<string, { path: Path; el: number }>();
    for (const b of bridge.bindings) {
      const key = groupKey(fields, b.path);
      const current = first.get(key);
      if (!current || b.el < current.el) first.set(key, { path: b.path, el: b.el });
    }
    return [...first.entries()].sort((a, b) => a[1].el - b[1].el).map(([key, zone]) => ({ key, path: zone.path }));
  }, [bridge.bindings, fields]);
  const selectedZone = selected ? zones.findIndex((z) => z.key === groupKey(fields, selected)) : -1;
  const goToZone = (index: number) => {
    const zone = zones[index];
    if (!zone) return;
    setPickedInPage(false);
    setSelected(zone.path);
    selectInPage(zone.path, true, wide ? "center" : "top");
  };
  const closeSelection = () => {
    setMultiPicks([]);
    setSelected(null);
    setInspectorOpen(false);
    selectInPage(null, false);
  };
  // Un champ prend le focus dans le panneau : la page montre l'élément correspondant.
  // Clic sur un bloc ou un élément de liste (titre replié, en-tête) : l'aperçu défile jusqu'à sa première zone.
  const onPanelClick = (event: React.MouseEvent) => {
    const target = event.target as HTMLElement;
    // Dans un champ, c'est le champ lui-même qui est montré (voir onPanelFocus).
    if (target.closest("[data-field]")) return;
    const holder = target.closest("[data-zone-path]");
    if (!holder) return;
    let zone: Path;
    try {
      zone = JSON.parse(holder.getAttribute("data-zone-path") ?? "[]") as Path;
    } catch {
      return;
    }
    const inside = bridge.bindings.filter((b) => zone.every((part, i) => b.path[i] === part));
    const first = inside.sort((a, b) => a.el - b.el)[0];
    if (first) selectInPage(first.path, true);
  };
  const onPanelFocus = (event: React.FocusEvent) => {
    const id = (event.target as HTMLElement).closest("[data-field]")?.getAttribute("data-field");
    const binding = id ? bridge.bindings.find((b) => fieldId(b.path) === id) : undefined;
    if (binding) selectInPage(binding.path, true);
  };

  const changes = React.useMemo(() => countChanges(base, values, dataFields), [base, values, dataFields]);
  const dirty = changes > 0;
  dirtyRef.current = dirty;
  const deploy = useDeployStatus(siteSlug, commitSha);

  // SHA de base toujours à jour (lu par les effets sans fermeture périmée).
  const baseShaRef = React.useRef(baseSha);
  baseShaRef.current = baseSha;
  const docKey = React.useRef(`${doc.path}@${doc.sha}`);

  // Brouillon retrouvé à l'ouverture.
  React.useEffect(() => {
    const stored = readDraft(draftKey(siteSlug, doc.path));
    setDraft(stored && !deepEqual(stripInternal(stored.values), stripInternal(doc.values)) ? stored : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteSlug, doc.path]);

  // Nouveau document reçu du serveur (autre langue, rechargement) : on repart de zéro,
  // sauf s'il s'agit de notre propre enregistrement.
  React.useEffect(() => {
    const key = `${doc.path}@${doc.sha}`;
    if (key === docKey.current) return;
    docKey.current = key;
    if (doc.sha === baseShaRef.current) return;
    const fresh = withKeys(doc.values, dataFields);
    setBase(fresh);
    setValues(fresh);
    resetUndo(fresh);
    setBaseSha(doc.sha);
    setTouched(new Set());
    setShowAllErrors(false);
    setServerErrors({});
    setSaveState("clean");
  }, [doc, dataFields]);

  React.useEffect(() => {
    if (saveState === "clean" || saveState === "saved") {
      if (dirty) setSaveState("dirty");
    } else if (saveState === "dirty" && !dirty) setSaveState("clean");
  }, [dirty, saveState]);

  useAutoDraft(storageKey, dirty && !readOnly, () => ({ baseSha, base, values }), [values]);
  React.useEffect(() => {
    if (!dirty) clearDraft(storageKey);
  }, [dirty, storageKey]);

  useUnsavedGuard(dirty, (href) => setPendingHref(href));

  const pickMedia = React.useCallback(
    (request: MediaPickerRequest) => new Promise<string | null>((resolve) => setPicker({ ...request, resolve })),
    [],
  );

  // Erreurs en cours (validation en direct + refus du serveur) : la liste se vide à mesure qu'on corrige.
  const currentErrors = React.useMemo(() => ({ ...(validation.ok ? {} : validation.errors), ...serverErrors }), [validation, serverErrors]);
  const focusFirstError = () => setErrorsOpen(true);

  // « Aller au champ » : bonne couche (saison ou commun), mode formulaire (tous les champs), puis le champ
  // ou, à défaut, son plus proche parent affiché.
  const goToError = (key: string) => {
    const path = splitKey(key);
    let rel = path;
    if (doc.seasonIds?.includes(String(path[0])) && path.length > 1) {
      layers.setTarget(String(path[0]));
      rel = path.slice(1);
    } else if (layers.seasonal) layers.setTarget(null);
    setErrorsOpen(false);
    setShowAllErrors(true);
    setMode("form");
    const focus = (tries: number) => {
      for (let k = rel.length; k > 0; k--) {
        const el = document.getElementById(fieldId(rel.slice(0, k)));
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          (el as HTMLElement).focus?.({ preventScroll: true });
          return;
        }
      }
      if (tries > 0) setTimeout(() => focus(tries - 1), 80);
    };
    setTimeout(() => focus(10), 50);
  };
  // Erreur dans une saison : on retire la valeur de la saison, la page reprend le contenu hérité.
  const revertError = (key: string) => {
    const path = splitKey(key);
    setValues((prev) => deleteIn(prev, path, true));
    setServerErrors((prev) => {
      const next = { ...prev };
      for (const k of Object.keys(next)) if (k === key || k.startsWith(`${key}.`)) delete next[k];
      return next;
    });
    toast.success(t("editor.errorList.reverted"));
  };

  const persist = async (nextValues: Values, sha: string | null, resolution = false) => {
    savingRef.current = true;
    setSaveState("saving");
    const result = await saveDocumentAction(siteSlug, { path: doc.path, baseSha: sha, values: nextValues, resolution });
    savingRef.current = false;
    if (!result.ok) {
      setSaveState("error");
      toast.error(t("save.error"), { description: result.error });
      return;
    }
    const data = result.data;
    if (data.status === "saved") {
      baseShaRef.current = data.sha;
      const saved = reindexOrigins(nextValues, dataFields);
      setBase(saved);
      setValues(saved);
      resetUndo(saved);
      setBaseSha(data.sha);
      setCommitSha(data.commitSha);
      setServerErrors({});
      setShowAllErrors(false);
      clearDraft(storageKey);
      setSaveState("saved");
      toast.success(t("editor.savedToast"), { description: t("editor.savedDescription") });
      setTimeout(() => setSaveState((s) => (s === "saved" ? "clean" : s)), 2500);
    } else if (data.status === "unchanged") {
      setSaveState("clean");
      toast(t("editor.unchangedToast"));
    } else if (data.status === "invalid") {
      setServerErrors(data.errors);
      setShowAllErrors(true);
      setSaveState("error");
      toast.error(t("editor.invalidToast"));
      focusFirstError();
    } else {
      setSaveState("dirty");
      setConflict({ base, mine: nextValues, theirs: withKeys(data.theirs.values, dataFields), theirsSha: data.theirs.sha, author: data.author });
    }
  };

  const save = () => {
    if (readOnly || savingRef.current || !dirty) return;
    if (!validation.ok) {
      setShowAllErrors(true);
      setSaveState("error");
      toast.error(t("editor.invalidToast"));
      focusFirstError();
      return;
    }
    void persist(values, baseSha);
  };
  useSaveShortcut(save);

  saveRef.current = save;

  const discard = () => {
    // Éléments ajoutés, déplacés ou retirés dans l'aperçu : on recharge la page enregistrée.
    if (structureDirty.current) {
      structureDirty.current = false;
      setReloads((n) => n + 1);
    }
    setValues(base);
    resetUndo(base);
    setServerErrors({});
    setShowAllErrors(false);
    clearDraft(storageKey);
    setSaveState("clean");
  };

  // ⌘Z / ⇧⌘Z : une étape à la fois ; l'aperçu rejoue l'opération de structure correspondante (ou se recharge).
  const runHistory = (direction: "undo" | "redo") => {
    if (readOnly) return;
    const result = direction === "undo" ? undoStep(undoRef.current) : redoStep(undoRef.current);
    if (!result) {
      toast(t(direction === "undo" ? "editor.history.nothingToUndo" : "editor.history.nothingToRedo"));
      return;
    }
    undoRef.current = result.state;
    setUndoTick((n) => n + 1);
    setValues(result.values);
    if (result.structure) {
      structureDirty.current = true;
      bridgeRef.current?.structure(result.structure);
      setSelected(null);
    } else if (result.reload) {
      structureDirty.current = true;
      setReloads((n) => n + 1);
      setSelected(null);
    }
  };
  const historyRef = React.useRef(runHistory);
  historyRef.current = runHistory;
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      // Dans un champ de saisie, ⌘Z reste celui du champ (texte en cours de frappe).
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('textarea, [contenteditable]:not([contenteditable="false"]), input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit])')) return;
      event.preventDefault();
      historyRef.current(key === "y" || event.shiftKey ? "redo" : "undo");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const resolveConflict = (mode: "mine" | "theirs" | "merged", resolved: Values) => {
    if (!conflict) return;
    const theirs = conflict.theirs;
    const sha = conflict.theirsSha;
    setConflict(null);
    setBase(theirs);
    setBaseSha(sha);
    if (mode === "theirs") {
      setValues(theirs);
      resetUndo(theirs);
      clearDraft(storageKey);
      setSaveState("clean");
      toast(t("conflict.resolved"), { description: "La version la plus récente est affichée." });
      return;
    }
    setValues(resolved);
    void persist(resolved, sha, true);
  };

  const restoreDraft = () => {
    if (!draft) return;
    if (draft.baseSha === baseSha) {
      setValues(withKeys(draft.values, dataFields));
    } else {
      // Le fichier a changé depuis le brouillon : fusion à trois versions.
      const merged = mergeThreeWay(draft.base, draft.values, base, dataFields);
      if (merged.conflicts.length) setConflict({ base: draft.base, mine: draft.values, theirs: base, theirsSha: baseSha, author: undefined });
      else setValues(withKeys(merged.merged, dataFields));
    }
    setDraft(null);
  };

  const onDelete = async () => {
    if (!doc.sha) return;
    const result = await deleteEntryAction(siteSlug, { path: doc.path, baseSha: doc.sha });
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    clearDraft(storageKey);
    toast.success(t("editor.deleted"));
    router.push(entryHref(siteSlug, entry));
  };

  // Aperçus Google et réseaux sociaux (si la config a des champs SEO).
  const preview = React.useMemo<PreviewData>(() => {
    const title = findField(fields, (f) => f.type === "seo_title");
    const description = findField(fields, (f) => f.type === "seo_description");
    if (!title && !description) return null;
    const image =
      findField(fields, (f) => f.type === "image" && /og|share|partage|social/i.test(f.name)) ??
      (title ? findField(fields, (f) => f.type === "image" && title.path.length > 1, title.path.slice(0, -1)) : null);
    const urlField = typeof shown.url === "string" ? shown.url : "";
    const base = (seoUrl ?? siteUrl ?? "https://www.example.com").replace(/\/$/, "");
    return {
      title: String(title ? (getIn(shown, title.path) ?? "") : ""),
      description: stripTags(String(description ? (getIn(shown, description.path) ?? "") : "")),
      image: image ? mediaSrc(siteSlug, media, getIn(shown, image.path)) : null,
      url: urlField.startsWith("http") ? urlField : `${base}${urlField.startsWith("/") ? urlField : ""}`,
      siteName,
    };
  }, [fields, shown, seoUrl, siteUrl, siteSlug, media, siteName]);

  const mainUrl = typeof shown.url === "string" && shown.url && siteUrl ? `${siteUrl.replace(/\/$/, "")}${shown.url.startsWith("/") ? shown.url : `/${shown.url}`}` : null;
  const pageUrl = seasonHasOwnAddress && seasonPagePath && siteUrl ? `${siteUrl.replace(/\/$/, "")}${seasonPagePath}` : typeof shown.url === "string" && shown.url && siteUrl ? `${siteUrl.replace(/\/$/, "")}${shown.url.startsWith("/") ? shown.url : `/${shown.url}`}` : siteUrl;

  const context: EditorContextValue = {
    siteSlug,
    media,
    readOnly,
    dir: directionFor(doc.locale),
    locale: doc.locale,
    onChange,
    onBlur,
    errorFor,
    pickMedia,
    siteUrl,
    layering: layers.layering,
  };

  const sections = React.useMemo(() => buildSections(fields), [fields]);
  const seoSections = React.useMemo(
    () =>
      buildSections(fields)
        .map((section) => (section.kind === "group" ? { ...section, fields: section.fields.filter((f) => seoNames.has(f.name)) } : section))
        .filter((section) => (section.kind === "group" ? section.fields.length > 0 : seoNames.has(section.field.name))),
    [fields, seoNames],
  );

  // Onglet SEO : contrôles rapides et adresses / canonical de chaque version de la page.
  const seoChecks = preview
    ? [
        { ok: preview.title.length >= 30 && preview.title.length <= 60, label: t("seo.checkTitle", { count: preview.title.length }) },
        { ok: preview.description.length >= 120 && preview.description.length <= 160, label: t("seo.checkDescription", { count: preview.description.length }) },
        { ok: Boolean(preview.image), label: t("seo.checkImage") },
      ]
    : [];
  const seoVersions = (() => {
    if (!seasons?.seo || !pagePreview || !doc.seasonIds) return [];
    const options = {
      url: pagePreview.pagePath,
      active: seasonNow ?? null,
      seasonIds: seasons.list.map((season) => season.id),
      defaultDoc: doc.fallback?.values ?? null,
      independentPath: seasons.independentPath,
      mainPage,
    };
    const rows = [{ label: t("seo.mainVersion"), page: seasonalPage(values, options) }];
    for (const season of seasons.list.filter((s) => doc.seasonIds?.includes(s.id))) rows.push({ label: season.label, page: seasonalPage(values, { ...options, view: season.id }) });
    return rows.filter((row): row is { label: string; page: NonNullable<typeof row.page> } => Boolean(row.page));
  })();
  const seoSummary = (
    <SectionCard id="seo-summary" title={t("seo.title")} description={t("seo.description")}>
      {seoChecks.length > 0 && (
        <ul className="space-y-1.5 text-sm" data-seo-checks>
          {seoChecks.map((check) => (
            <li key={check.label} className="flex items-start gap-2">
              <span aria-hidden className={cn("mt-1.5 size-2 shrink-0 rounded-full", check.ok ? "bg-success" : "bg-warning")} />
              <span>
                <span className="sr-only">{check.ok ? t("seo.ok") : t("seo.toImprove")} : </span>
                {check.label}
              </span>
            </li>
          ))}
        </ul>
      )}
      {seoVersions.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted">{t("seo.versions")}</p>
          <ul className="divide-y divide-border rounded-lg border border-border text-xs" data-seo-versions>
            {seoVersions.map(({ label, page }) => (
              <li key={label} className="grid gap-0.5 px-3 py-2 sm:grid-cols-[110px_minmax(0,1fr)]">
                <span className="font-medium">{label}</span>
                <span className="min-w-0 text-muted">
                  <span className="font-mono">{page.path}</span> ·{" "}
                  {page.indexable ? t("seo.indexed") : t("seo.canonicalTo", { path: page.canonical })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-subtle">{t("seo.aiNote")}</p>
    </SectionCard>
  );
  const crumbs = [
    { label: siteName, href: `/sites/${siteSlug}` },
    ...(entry.type === "collection" ? [{ label: entry.label, href: entryHref(siteSlug, entry) }] : []),
    { label: entry.type === "collection" ? doc.label : entry.label },
  ];

  // Adresse de la version affichée et sa canonical (avec seasons.seo : chaque saison a sa propre adresse).
  const absolute = (path: string) => (siteUrl ? `${siteUrl.replace(/\/$/, "")}${path.startsWith("/") ? path : `/${path}`}` : path);
  const nowLabel = seasons?.list.find((season) => season.id === seasonNow)?.label ?? "";
  let addressText: string;
  let seoNote: string | null = null;
  if (!layers.season && pageSeo?.main) {
    const main = pageSeo.main;
    addressText =
      main.season === null
        ? t("seasons.editor.mainNeutral", { url: absolute(main.path) })
        : main.indexable
          ? t("seasons.editor.mainSeason", { url: absolute(main.path), season: nowLabel })
          : t("seasons.editor.mainCanonical", { url: absolute(main.path), season: nowLabel, canonical: absolute(main.canonical) });
  } else if (layers.season && pageSeo?.view) {
    const view = pageSeo.view;
    addressText = view.indexable
      ? t("seasons.editor.viewIndexed", { url: absolute(view.path) })
      : t("seasons.editor.viewVisitors", { url: absolute(view.path), main: absolute(view.canonical) });
    if (view.indexable && pageSeo.main?.canonical === view.path) seoNote = t("seasons.editor.mainFollows", { season: layers.season.label, main: absolute(pageSeo.main.path) });
    else if (view.indexable) seoNote = t("seasons.editor.independentPage", { path: view.path });
  } else if (!layers.season) {
    addressText = t(mainPage === "neutral" ? "seasons.editor.addressNeutral" : "seasons.editor.address", { url: mainUrl ?? pageUrl ?? "" });
  } else {
    // Sans adresses par saison (seasons.seo absent) : la saison s'affiche à l'adresse principale pendant sa période.
    addressText =
      layers.target === seasonNow
        ? t("seasons.editor.addressCurrent", { url: mainUrl ?? "", season: layers.season.label })
        : t("seasons.editor.addressLater", { url: mainUrl ?? "", season: layers.season.label });
  }

  // Champs propres à la saison modifiée : référencement (si le schéma n'a pas de « seo ») et page indépendante.
  const seasonExtras = React.useMemo(() => {
    const layer = layers.target ? dataFields.find((f) => f.name === layers.target && f.type === "object") : undefined;
    return layer && layer.type === "object" ? layer.fields.filter((f) => !fields.some((c) => c.name === f.name)) : [];
  }, [layers.target, dataFields, fields]);

  // Sélecteur de version (Commun · saisons) : dans le corps du formulaire, ou sous l'en-tête en mode visuel
  // (le panneau de droite n'affiche alors que la zone sélectionnée).
  const seasonControls = (
    <>
      {layers.seasonal && seasons && doc.seasonIds && (
        <SeasonBar
          seasons={seasons.list.filter((season) => doc.seasonIds?.includes(season.id)).map((season) => ({ id: season.id, label: season.label, color: season.color }))}
          target={layers.target}
          counts={layers.counts}
          language={layers.fallbackLanguage}
          onSelect={layers.setTarget}
        />
      )}
      {layers.seasonal && (mainUrl || pageUrl) && (
        <p className="text-xs text-muted" data-page-address>
          {addressText}
        </p>
      )}
      {seoNote && (
        <p className="rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted" role="note" data-page-seo>
          {seoNote}
        </p>
      )}
      {previewIsOtherSeason && seasons && (
        <p className="rounded-lg bg-warning-soft px-3 py-2 text-xs" role="note">
          {mainPage === "neutral"
            ? t("seasons.editor.previewNeutral", { season: layers.season?.label ?? "" })
            : t("seasons.editor.previewOther", {
                now: seasons.list.find((season) => season.id === seasonNow)?.label ?? String(seasonNow),
                season: layers.season?.label ?? "",
              })}
        </p>
      )}
    </>
  );

  // Formulaire complet (mode formulaire, ou panneau du mode visuel sans sélection).
  const formBody = (
    <>
      <AnimatePresence>
        {draft && !readOnly && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="flex flex-col gap-3 rounded-xl border border-[color-mix(in_oklab,var(--warning)_30%,transparent)] bg-warning-soft px-4 py-3 sm:flex-row sm:items-center">
              <p className="flex-1 text-sm">
                {t("editor.draftFound")} <span className="text-muted">({formatRelative(draft.at)})</span>
              </p>
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" onClick={() => (clearDraft(storageKey), setDraft(null))}>
                  {t("editor.draftDiscard")}
                </Button>
                <Button size="sm" variant="primary" onClick={restoreDraft}>
                  {t("editor.draftRestore")}
                </Button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {readOnly && (
        <p className="flex items-center gap-2 rounded-xl bg-surface-2 px-4 py-3 text-sm text-muted">
          <Lock className="size-4" /> {t("editor.readOnlyNotice")}
        </p>
      )}

      {!visual && seasonControls}

      {seoMode && seoSummary}
      {(seoMode ? seoSections : sections).map((section) => {
        if (section.kind === "group") {
          // Une saison ne personnalise pas les champs en lecture seule : un groupe qui n'en contient que ça disparaît.
          const groupFields = layers.target ? section.fields.filter((field) => !field.readonly) : section.fields;
          if (groupFields.length === 0) return null;
          return (
            <SectionCard key={section.key} id={section.key}>
              {groupFields.map((field) => (
                <FieldRenderer key={field.name} field={field} path={[field.name]} value={shown[field.name]} />
              ))}
            </SectionCard>
          );
        }
        if (section.kind === "object") {
          const data = (shown[section.field.name] ?? {}) as Values;
          return (
            <SectionCard key={section.key} id={section.key} zonePath={[section.field.name]} title={fillLabel(section.field.label, data)} description={section.field.description} defaultOpen={!section.field.collapsed}>
              <ObjectMasking field={section.field} path={[section.field.name]} />
              {shownFields(section.field.fields, data).map((child) => (
                <FieldRenderer key={child.name} field={child} path={[section.field.name, child.name]} value={data[child.name]} />
              ))}
            </SectionCard>
          );
        }
        return (
          <SectionCard key={section.key} id={section.key}>
            <FieldRenderer field={section.field} path={[section.field.name]} value={shown[section.field.name]} />
          </SectionCard>
        );
      })}
      {seasonExtras.length > 0 && layers.layering && (
        <SectionCard id="season-extras" title={t("seasons.editor.seoTitle")} defaultOpen={seoMode}>
          {seasonExtras.map((field) => (
            <FieldRenderer key={field.name} field={field} path={[field.name]} value={layers.layering?.layerValue([field.name])} />
          ))}
        </SectionCard>
      )}
    </>
  );

  const saveBar = (
    <SaveBar
      state={saveState}
      changes={changes}
      readOnly={readOnly}
      deployState={commitSha ? (deploy?.state ?? "pending") : undefined}
      deployUrl={deploy?.url}
      onSave={save}
      onDiscard={discard}
      onShowErrors={Object.keys(currentErrors).length > 0 ? () => setErrorsOpen(true) : undefined}
      onUndo={undoRef.current.past.length > 0 ? () => runHistory("undo") : undefined}
      onRedo={undoRef.current.future.length > 0 ? () => runHistory("redo") : undefined}
    />
  );

  const header = (
    <PageHeader
      crumbs={crumbs}
      title={doc.label}
      compact={visual}
      className={visual ? "shrink-0 border-b border-border" : "pb-4"}
      actions={
        <>
          {(pagePreview || seoNames.size > 0) && (
            <div role="radiogroup" aria-label={t("visual.mode")} className="inline-flex h-8 items-center gap-0.5 rounded-lg bg-surface-2 p-0.5 ring-1 ring-border ring-inset">
              {(
                [
                  ...(pagePreview ? ([["visual", ScanEye]] as const) : []),
                  ["form", Rows3],
                  ...(seoNames.size > 0 ? ([["seo", SearchCheck]] as const) : []),
                ] as const
              ).map(([value, Icon]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={value === "seo" ? seoMode : value === "form" ? mode === "form" || (mode === "seo" && !seoMode) || (mode === "visual" && !pagePreview) : mode === value}
                  onClick={() => setMode(value)}
                  data-focus-ring
                  className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-muted transition-all hover:text-foreground focus-ring aria-checked:bg-surface aria-checked:text-foreground aria-checked:shadow-sm"
                >
                  <Icon className="size-3.5" />
                  <span className="max-sm:sr-only">{t(value === "visual" ? "visual.visual" : value === "seo" ? "seo.tab" : "visual.form")}</span>
                </button>
              ))}
            </div>
          )}
          {visual && wide && (
            <div role="radiogroup" aria-label={t("visual.device")} className="inline-flex h-8 items-center gap-0.5 rounded-lg bg-surface-2 p-0.5 ring-1 ring-border ring-inset">
              {(
                [
                  ["desktop", Monitor, t("visual.desktop")],
                  ["tablet", Tablet, t("visual.tablet")],
                  ["mobile", Smartphone, t("visual.mobile")],
                ] as const
              ).map(([value, Icon, label]) => (
                <Tooltip key={value} content={label}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={device === value}
                    aria-label={label}
                    onClick={() => setDevice(value)}
                    data-focus-ring
                    className="grid size-7 place-items-center rounded-md text-muted transition-all hover:text-foreground focus-ring aria-checked:bg-surface aria-checked:text-foreground aria-checked:shadow-sm"
                  >
                    <Icon className="size-3.5" />
                  </button>
                </Tooltip>
              ))}
            </div>
          )}
          {doc.translations.length > 1 && (
            <div role="navigation" aria-label={t("editor.translations")} className="inline-flex h-8 items-center gap-0.5 rounded-lg bg-surface-2 p-0.5 ring-1 ring-border ring-inset">
              {doc.translations.map((tr) =>
                tr.exists ? (
                  <Link
                    key={tr.locale}
                    href={tr.href ?? entryHref(siteSlug, entry, { locale: tr.locale, slug: doc.slug })}
                    aria-current={tr.locale === doc.locale ? "page" : undefined}
                    className="grid h-7 min-w-9 place-items-center rounded-md px-2 text-xs font-semibold text-muted uppercase transition-all hover:text-foreground aria-[current=page]:bg-surface aria-[current=page]:text-foreground aria-[current=page]:shadow-sm"
                  >
                    {tr.locale}
                  </Link>
                ) : (
                  <Tooltip key={tr.locale} content={t("editor.missingTranslation")}>
                    <span className="grid h-7 min-w-9 cursor-not-allowed place-items-center rounded-md px-2 text-xs font-semibold text-subtle uppercase line-through">
                      {tr.locale}
                    </span>
                  </Tooltip>
                ),
              )}
            </div>
          )}
          {doc.promotions && doc.promotions.length > 0 && (
            <PromoteMenu siteSlug={siteSlug} path={doc.path} promotions={doc.promotions} dirty={dirty} readOnly={readOnly} />
          )}
          {pageUrl && (
            <Button asChild variant="ghost" className="max-sm:size-10 max-sm:px-0">
              <a href={pageUrl} target="_blank" rel="noreferrer" data-allow-leave>
                <ArrowUpRight />
                <span className="max-sm:sr-only">{t("editor.viewOnSite")}</span>
              </a>
            </Button>
          )}
          <Button variant="secondary" className={cn(!visual && "xl:hidden", "max-sm:size-10 max-sm:px-0")} onClick={() => setPanelOpen(true)}>
            <Eye />
            <span className="max-sm:sr-only">{preview ? t("editor.preview") : t("nav.history")}</span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={t("common.moreActions")} className="max-sm:size-10">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <Link href={`/sites/${siteSlug}/historique?fichier=${encodeURIComponent(doc.path)}`}>
                  <History /> {t("editor.fileHistory")}
                </Link>
              </DropdownMenuItem>
              {dirty && (
                <DropdownMenuItem onSelect={discard}>
                  <Undo2 /> {t("save.discard")}
                </DropdownMenuItem>
              )}
              {canDelete && !readOnly && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
                    <Trash2 /> {t("editor.deleteEntry")}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      }
    />
  );

  const inspector = (
    <Inspector
      fields={fields}
      values={shown}
      selected={selected}
      position={selectedZone >= 0 ? { index: selectedZone, count: zones.length } : null}
      onPrevious={() => goToZone(selectedZone - 1)}
      onNext={() => goToZone(selectedZone + 1)}
      onClose={closeSelection}
      focusField={!pickedInPage || !wide}
      itemActions={selectedItemActions}
      onResetPosition={selectedOffset ? () => onChange(selectedOffset, { x: 0, y: 0 }) : undefined}
      onCopy={selected ? () => copyZone(selected) : undefined}
      onPaste={selected && !readOnly ? () => pasteZone(selected) : undefined}
      unmatchedCount={bridge.status === "ready" ? bridge.unmatched.length : 0}
      crumbs={selectionCrumbs}
      onCrumb={onCrumb}
      stylePath={selected && bridgeRef.current ? (() => {
        const found = bridgeRef.current.styleFor(selected);
        return found ? splitDotted(found) : null;
      })() : null}
    >
      {formBody}
    </Inspector>
  );

  return (
    <EditorProvider value={context}>
      {visual && pagePreview ? (
        // data-visual-editor : zone où ⌘+ / ⌘− / ⌘0 règlent le zoom de l'aperçu (ailleurs, celui du navigateur).
        <div className="flex h-[calc(100dvh-3.5rem)] min-h-0 lg:h-dvh" data-visual-editor>
          <div className="flex min-w-0 flex-1 flex-col">
            {header}
            {layers.seasonal && (
              <div className="shrink-0 space-y-2 border-b border-border bg-surface px-4 py-2.5 sm:px-6">{seasonControls}</div>
            )}
            <PreviewCanvas
              className="min-h-0 flex-1"
              src={previewSrc}
              frameKey={frameKey}
              frameRef={frameRef}
              device={wide ? device : "mobile"}
              title={t("visual.frameTitle", { label: doc.label })}
              status={bridge.status}
              unreachable={bridge.unreachable}
              zones={zones.length}
              outlines={outlines === "on"}
              onToggleOutlines={() => setOutlines(outlines === "on" ? "off" : "on")}
              onReload={() => setReloads((n) => n + 1)}
              onUseForm={() => setMode("form")}
              opening={opening}
              actions={
                <StructurePanel
                  tree={bridge.tree.filter((node) => itemPathIn(node.item))}
                  lists={readOnly ? {} : editableLists(fields, shown)}
                  labelOf={(node) => crumbLabel(node)}
                  selected={selected && itemPathIn(selectedKey) ? selectedKey : null}
                  readOnly={readOnly}
                  onSelect={(item) => {
                    // Fil d'Ariane : les blocs parents d'après l'arborescence de la page.
                    const chain: ItemCrumb[] = [];
                    for (let node = bridge.tree.find((n) => n.item === item); node?.parent; ) {
                      const parent = bridge.tree.find((n) => n.item === node!.parent);
                      if (!parent) break;
                      chain.unshift({ item: parent.item, label: parent.label });
                      node = parent;
                    }
                    pickItem(item, chain, false);
                  }}
                  onMove={(item, list, index) => onItem({ action: "move", item, list, index })}
                  onRemove={(item) => onItem({ action: "remove", item })}
                />
              }
            >
              <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex flex-col items-center gap-2 px-3 sm:bottom-7">
                {!wide && (
                  <Button variant="secondary" size="sm" className="pointer-events-auto shadow-md" onClick={() => setInspectorOpen(true)}>
                    <ListChecks /> {t("visual.allFields")}
                  </Button>
                )}
                <div className="pointer-events-auto w-full max-w-xl">{saveBar}</div>
              </div>
            </PreviewCanvas>
          </div>
          {wide && (
            <aside
              className="h-full w-[400px] shrink-0 overflow-y-auto border-l border-border bg-surface scrollbar-thin 2xl:w-[440px]"
              aria-label={t("visual.edit")}
              onFocusCapture={onPanelFocus}
              onClickCapture={onPanelClick}
            >
              {inspector}
            </aside>
          )}
        </div>
      ) : (
        <div className="flex min-h-dvh">
          <div className="flex min-w-0 flex-1 flex-col">
            {header}
            <div className="mx-auto w-full max-w-3xl flex-1 space-y-4 px-4 pb-32 sm:px-8">{formBody}</div>
            <div className="sticky bottom-0 z-20 sm:bottom-4 sm:mx-auto sm:w-full sm:max-w-3xl sm:px-8">{saveBar}</div>
          </div>

        <aside className="sticky top-0 hidden h-dvh w-[380px] shrink-0 border-l border-border bg-[color-mix(in_oklab,var(--surface)_55%,var(--background))] xl:block">
          <EditorPanel siteSlug={siteSlug} path={doc.path} preview={preview} refreshKey={commitSha} />
        </aside>
        </div>
      )}

      {visual && !wide && (
        // Non modal et sans voile : la page reste visible (et cliquable) au-dessus du panneau de saisie.
        <Sheet open={inspectorOpen} modal={false} onOpenChange={(open) => (open ? setInspectorOpen(true) : closeSelection())}>
          <SheetContent
            side="bottom"
            overlay={false}
            hideClose
            className={cn("overflow-y-auto p-0 shadow-2xl", selected ? "max-h-[52dvh]" : "max-h-[80dvh]")}
            aria-describedby={undefined}
            onFocusCapture={onPanelFocus}
              onClickCapture={onPanelClick}
            onInteractOutside={(event) => event.preventDefault()}
          >
            <SheetTitle className="sr-only">{t("visual.edit")}</SheetTitle>
            {inspector}
          </SheetContent>
        </Sheet>
      )}

      <Sheet open={panelOpen} onOpenChange={setPanelOpen}>
        <SheetContent side="right" className="p-0" aria-describedby={undefined}>
          <SheetTitle className="sr-only">{t("editor.preview")}</SheetTitle>
          <EditorPanel siteSlug={siteSlug} path={doc.path} preview={preview} refreshKey={commitSha} />
        </SheetContent>
      </Sheet>

      <ErrorListDialog
        open={errorsOpen}
        onOpenChange={setErrorsOpen}
        errors={currentErrors}
        fields={dataFields}
        seasonIds={doc.seasonIds}
        readOnly={readOnly}
        onGo={goToError}
        onRevert={revertError}
      />
      <ConflictDialog state={conflict} fields={dataFields} onClose={() => setConflict(null)} onResolve={resolveConflict} />

      <MediaPickerDialog
        siteSlug={siteSlug}
        request={picker}
        onClose={(value) => {
          picker?.resolve(value);
          setPicker(null);
        }}
      />

      <AlertDialog open={pendingHref !== null} onOpenChange={(open) => !open && setPendingHref(null)}>
        <AlertDialogContent>
          <AlertDialogTitle>{t("editor.unsavedTitle")}</AlertDialogTitle>
          <AlertDialogDescription>{t("editor.unsavedText")}</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("editor.unsavedStay")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const href = pendingHref;
                setPendingHref(null);
                // Les modifications restent disponibles comme brouillon dans ce navigateur.
                if (href) router.push(href);
              }}
            >
              {t("editor.unsavedLeave")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogTitle>{t("editor.deleteTitle", { label: doc.label })}</AlertDialogTitle>
          <AlertDialogDescription>{t("editor.deleteText")}</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onDelete}>
              {t("common.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </EditorProvider>
  );
}
