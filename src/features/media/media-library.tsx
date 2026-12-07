"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, Check, Copy, ExternalLink, FileText, Search, Trash2, UploadCloud, X } from "lucide-react";
import { toast } from "sonner";
import type { MediaItem, MediaUsage } from "@/server/services/media";
import { deleteMediaAction, mediaUsageAction, mediaUsageCountsAction } from "@/server/actions/media";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { EmptyState } from "@/components/app/empty-state";
import { cn, formatBytes } from "@/lib/utils";
import { t, tn } from "@/lib/i18n";
import { MediaThumb } from "./media-thumb";
import { useMediaUpload, type UploadTask } from "./use-upload";

type Filter = "all" | "image" | "document" | "unused";

function normalize(value: string) {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function UploadQueue({ tasks, onClear }: { tasks: UploadTask[]; onClear: () => void }) {
  if (tasks.length === 0) return null;
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="fixed right-4 bottom-4 z-40 w-[min(360px,calc(100vw-2rem))] overflow-hidden rounded-xl border border-border bg-surface shadow-lg"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center justify-between border-b border-border px-3.5 py-2.5">
        <p className="text-sm font-medium">Envois</p>
        <Button size="icon-sm" variant="ghost" aria-label={t("common.close")} onClick={onClear}>
          <X />
        </Button>
      </div>
      <ul className="max-h-64 divide-y divide-border overflow-y-auto scrollbar-thin">
        {tasks.map((task) => (
          <li key={task.id} className="flex items-center gap-3 px-3.5 py-2.5">
            <span className="grid size-5 shrink-0 place-items-center">
              {task.status === "done" ? (
                <Check className="size-4 text-success" />
              ) : task.status === "error" ? (
                <AlertCircle className="size-4 text-danger" />
              ) : (
                <Spinner className="text-muted" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">{task.name}</span>
              <span className={cn("block truncate text-xs", task.status === "error" ? "text-danger" : "text-muted")}>
                {task.status === "optimizing" ? "Optimisation…" : task.status === "uploading" ? `Envoi… ${task.detail ?? ""}` : task.detail}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </motion.div>
  );
}

function MediaDetail({
  siteSlug,
  item,
  canWrite,
  onClose,
  onDeleted,
}: {
  siteSlug: string;
  item: MediaItem | null;
  canWrite: boolean;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [usage, setUsage] = React.useState<MediaUsage[] | null>(null);
  const [size, setSize] = React.useState<{ w: number; h: number } | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [confirm, setConfirm] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);

  React.useEffect(() => {
    setUsage(null);
    setSize(null);
    setCopied(false);
    if (!item) return;
    mediaUsageAction(siteSlug, item.path).then((r) => setUsage(r.ok ? r.data : []));
  }, [item, siteSlug]);

  const copy = async () => {
    if (!item) return;
    await navigator.clipboard.writeText(item.publicPath);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const remove = async () => {
    if (!item) return;
    setDeleting(true);
    const result = await deleteMediaAction(siteSlug, { path: item.path, sha: item.sha });
    setDeleting(false);
    setConfirm(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success("Média supprimé");
    onDeleted();
  };

  return (
    <Sheet open={Boolean(item)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-[min(100vw,480px)]">
        {item && (
          <>
            <SheetHeader>
              <SheetTitle className="truncate">{item.name}</SheetTitle>
              <SheetDescription>
                {item.ext.toUpperCase()} · {formatBytes(item.size)}
                {size && ` · ${size.w} × ${size.h} px`}
              </SheetDescription>
            </SheetHeader>
            <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-5 scrollbar-thin">
              <div className="overflow-hidden rounded-xl ring-1 ring-border">
                {item.kind === "image" ? (
                  <div className={cn("flex max-h-[42vh] items-center justify-center bg-surface-2", item.ext === "svg" && "p-8")}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.url}
                      alt=""
                      className="max-h-[42vh] w-auto object-contain"
                      onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
                    />
                  </div>
                ) : (
                  <MediaThumb item={item} className="aspect-[4/3]" />
                )}
              </div>

              <dl className="space-y-3 text-sm">
                <div>
                  <dt className="mb-1 text-xs font-medium text-muted">Chemin à utiliser dans le contenu</dt>
                  <dd className="flex items-center gap-2">
                    <code className="min-w-0 flex-1 truncate rounded-md bg-surface-2 px-2 py-1.5 font-mono text-xs">{item.publicPath}</code>
                    <Button size="icon-sm" variant="ghost" onClick={copy} aria-label={t("common.copy")}>
                      {copied ? <Check className="text-success" /> : <Copy />}
                    </Button>
                  </dd>
                </div>
                <div>
                  <dt className="mb-1 text-xs font-medium text-muted">Fichier dans le dépôt</dt>
                  <dd className="truncate font-mono text-xs text-muted">{item.path}</dd>
                </div>
              </dl>

              <section>
                <h3 className="mb-2 text-xs font-medium text-muted">Utilisé dans</h3>
                {!usage ? (
                  <div className="space-y-2">
                    <Skeleton className="h-9" />
                    <Skeleton className="h-9 w-2/3" />
                  </div>
                ) : usage.length === 0 ? (
                  <p className="rounded-lg bg-surface-2 px-3 py-2.5 text-sm text-muted">Ce média n&apos;est utilisé dans aucun contenu.</p>
                ) : (
                  <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
                    {usage.map((u) => (
                      <li key={u.href}>
                        <Link href={u.href} className="flex items-center gap-2 px-3 py-2.5 text-sm transition-colors hover:bg-surface-2 focus-ring" data-focus-ring>
                          <FileText className="size-4 shrink-0 text-subtle" />
                          <span className="min-w-0 flex-1 truncate">{u.title}</span>
                          <span className="shrink-0 text-xs text-subtle">{u.subtitle}</span>
                          {u.locale && (
                            <Badge variant="outline" className="uppercase">
                              {u.locale}
                            </Badge>
                          )}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
            <div className="flex items-center gap-2 border-t border-border p-4">
              <Button asChild variant="secondary">
                <a href={item.url} target="_blank" rel="noreferrer">
                  <ExternalLink /> Ouvrir
                </a>
              </Button>
              {canWrite && (
                <Button
                  variant="destructive-ghost"
                  className="ml-auto"
                  disabled={!usage || usage.length > 0}
                  title={usage && usage.length > 0 ? "Retirez ce média des contenus avant de le supprimer." : undefined}
                  onClick={() => setConfirm(true)}
                >
                  <Trash2 /> {t("common.delete")}
                </Button>
              )}
            </div>
            <AlertDialog open={confirm} onOpenChange={setConfirm}>
              <AlertDialogContent>
                <AlertDialogTitle>Supprimer « {item.name} » ?</AlertDialogTitle>
                <AlertDialogDescription>Le fichier sera retiré du site. Il restera récupérable dans l&apos;historique Git.</AlertDialogDescription>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
                  <AlertDialogAction variant="destructive" onClick={remove} disabled={deleting}>
                    {t("common.delete")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

export function MediaLibrary({
  siteSlug,
  items,
  config,
  canWrite,
}: {
  siteSlug: string;
  items: MediaItem[];
  config: { maxSizeMb: number; accept: string[] };
  canWrite: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [query, setQuery] = React.useState("");
  const [filter, setFilter] = React.useState<Filter>("all");
  const [dragging, setDragging] = React.useState(false);
  const dragDepth = React.useRef(0);
  const fileInput = React.useRef<HTMLInputElement>(null);
  const searchRef = React.useRef<HTMLInputElement>(null);
  const { upload, tasks, busy, clearDone } = useMediaUpload(siteSlug, config);
  const [queueVisible, setQueueVisible] = React.useState(false);
  const PAGE = 60;
  const [limit, setLimit] = React.useState(PAGE);
  // Usages chargés après l'affichage (lecture de tous les contenus du site).
  const [usage, setUsage] = React.useState<Record<string, number> | null>(null);
  React.useEffect(() => {
    let cancelled = false;
    mediaUsageCountsAction(siteSlug).then((r) => !cancelled && r.ok && setUsage(r.data));
    return () => {
      cancelled = true;
    };
  }, [siteSlug, items]);
  const usageOf = (item: MediaItem) => (usage ? (usage[item.path] ?? 0) : item.usageCount);

  const selectedPath = searchParams.get("fichier");
  const selected = items.find((i) => i.path === selectedPath) ?? null;
  const select = (path: string | null) => {
    const params = new URLSearchParams(searchParams.toString());
    if (path) params.set("fichier", path);
    else params.delete("fichier");
    router.replace(`${pathname}${params.size ? `?${params}` : ""}`, { scroll: false });
  };

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/" && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const onFiles = async (files: File[]) => {
    if (!canWrite || files.length === 0) return;
    setQueueVisible(true);
    const uploaded = await upload(files);
    if (uploaded.length) router.refresh();
  };

  const visible = items.filter((item) => {
    if (filter === "image" && item.kind !== "image") return false;
    if (filter === "document" && item.kind === "image") return false;
    if (filter === "unused" && usageOf(item) !== 0) return false;
    return !query || normalize(item.name).includes(normalize(query));
  });

  const filters: Array<[Filter, string, number]> = [
    ["all", t("common.all"), items.length],
    ["image", "Images", items.filter((i) => i.kind === "image").length],
    ["document", "Documents", items.filter((i) => i.kind !== "image").length],
    ["unused", "Non utilisés", usage ? items.filter((i) => usageOf(i) === 0).length : -1],
  ];

  return (
    <div
      className="relative min-h-[60vh]"
      onDragEnter={(e) => {
        if (!canWrite || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        dragDepth.current++;
        setDragging(true);
      }}
      onDragOver={(e) => canWrite && e.preventDefault()}
      onDragLeave={() => {
        dragDepth.current--;
        if (dragDepth.current <= 0) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        void onFiles(Array.from(e.dataTransfer.files));
      }}
    >
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <Input
          ref={searchRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Rechercher un média…"
          aria-label="Rechercher un média"
          leading={<Search />}
          trailing={<Kbd className="mr-1 max-sm:hidden">/</Kbd>}
          className="lg:w-72"
        />
        <div role="radiogroup" aria-label="Filtrer" className="flex flex-wrap gap-1.5">
          {filters.map(([value, label, count]) => (
            <button
              key={value}
              role="radio"
              aria-checked={filter === value}
              onClick={() => setFilter(value)}
              data-focus-ring
              className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-sm text-muted ring-1 ring-border transition-colors ring-inset focus-ring hover:text-foreground aria-checked:bg-foreground aria-checked:text-background aria-checked:ring-foreground max-sm:h-9"
            >
              {label}
              {count >= 0 && <span className="text-xs tabular-nums">{count}</span>}
            </button>
          ))}
        </div>
        {canWrite && (
          <div className="lg:ml-auto">
            <Button variant="primary" onClick={() => fileInput.current?.click()} loading={busy}>
              <UploadCloud /> Ajouter des médias
            </Button>
            <input
              ref={fileInput}
              type="file"
              multiple
              className="hidden"
              accept={config.accept.map((e) => `.${e}`).join(",")}
              onChange={(e) => {
                if (e.target.files?.length) void onFiles(Array.from(e.target.files));
                e.target.value = "";
              }}
            />
          </div>
        )}
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border-strong bg-surface">
          <EmptyState
            illustration="media"
            title="Aucun média"
            description={canWrite ? "Glissez vos photos et documents ici : les images sont optimisées automatiquement pour le web." : "Aucun média pour l'instant."}
            action={
              canWrite && (
                <Button variant="primary" onClick={() => fileInput.current?.click()}>
                  <UploadCloud /> Ajouter des médias
                </Button>
              )
            }
          />
        </div>
      ) : visible.length === 0 ? (
        <EmptyState size="sm" illustration="search" title="Aucun résultat" description={query ? `Rien ne correspond à « ${query} ».` : "Aucun média dans cette catégorie."} />
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {visible.slice(0, limit).map((item) => (
            <li key={item.path}>
              <button
                type="button"
                onClick={() => select(item.path)}
                data-focus-ring
                className="group w-full overflow-hidden rounded-xl bg-surface text-left shadow-xs ring-1 ring-border transition-[box-shadow,transform] duration-200 focus-ring hover:-translate-y-0.5 hover:shadow-md hover:ring-border-strong"
              >
                <MediaThumb item={item} className="aspect-[4/3]" />
                <div className="border-t border-border px-3 py-2">
                  <p className="truncate text-sm font-medium">{item.name}</p>
                  <p className="flex items-center gap-1.5 text-xs text-muted">
                    <span>{formatBytes(item.size)}</span>
                    {usageOf(item) < 0 ? null : usageOf(item) === 0 ? (
                      <span className="text-subtle">· non utilisé</span>
                    ) : (
                      <span>· {tn("media.usage", usageOf(item))}</span>
                    )}
                  </p>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
      {visible.length > limit && (
        <div className="mt-6 flex justify-center">
          <Button onClick={() => setLimit((l) => l + PAGE)}>
            Afficher plus ({visible.length - limit} restants)
          </Button>
        </div>
      )}

      <AnimatePresence>
        {dragging && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-[color-mix(in_oklab,var(--background)_70%,transparent)] p-6 backdrop-blur-sm"
          >
            <div className="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-accent bg-surface px-12 py-10 text-center shadow-lg">
              <span className="grid size-12 place-items-center rounded-full bg-accent text-accent-foreground">
                <UploadCloud className="size-6" />
              </span>
              <p className="font-display text-3xl">Déposez vos fichiers</p>
              <p className="text-sm text-muted">Les images seront optimisées en WebP · {config.maxSizeMb} Mo max.</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {queueVisible && (
        <UploadQueue
          tasks={tasks}
          onClear={() => {
            clearDone();
            if (!busy) setQueueVisible(false);
          }}
        />
      )}

      <MediaDetail
        siteSlug={siteSlug}
        item={selected}
        canWrite={canWrite}
        onClose={() => select(null)}
        onDeleted={() => {
          select(null);
          router.refresh();
        }}
      />
    </div>
  );
}
