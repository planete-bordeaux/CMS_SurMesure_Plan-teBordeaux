"use client";

import * as React from "react";
import { Check, Search, UploadCloud } from "lucide-react";
import type { MediaItem } from "@/server/services/media";
import { listMediaAction } from "@/server/actions/media";
import type { MediaPickerRequest } from "@/features/editor/editor-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { EmptyState } from "@/components/app/empty-state";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { MediaThumb } from "./media-thumb";
import { useMediaUpload } from "./use-upload";

type Library = Awaited<ReturnType<typeof listMediaAction>> extends infer R ? (R extends { ok: true; data: infer D } ? D : never) : never;

function normalize(value: string) {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Sélection d'un média depuis un champ image ou fichier (avec envoi direct). */
export function MediaPickerDialog({
  siteSlug,
  request,
  onClose,
}: {
  siteSlug: string;
  request: MediaPickerRequest | null;
  onClose: (publicPath: string | null) => void;
}) {
  const [library, setLibrary] = React.useState<Library | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [query, setQuery] = React.useState("");
  const [selected, setSelected] = React.useState<string | null>(null);
  const fileInput = React.useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = React.useState(false);

  const load = React.useCallback(async () => {
    const result = await listMediaAction(siteSlug);
    if (result.ok) setLibrary(result.data);
    else setError(result.error);
    return result.ok ? result.data : null;
  }, [siteSlug]);

  React.useEffect(() => {
    if (!request) return;
    setQuery("");
    setSelected(request.current ?? null);
    void load();
  }, [request, load]);

  const { upload, busy } = useMediaUpload(siteSlug, {
    maxSizeMb: library?.config.maxSizeMb ?? 10,
    accept: library?.config.accept ?? [],
  });

  const onFiles = async (files: File[]) => {
    const uploaded = await upload(files);
    await load();
    if (uploaded[0]) setSelected(uploaded[0].publicPath);
  };

  const accept = request?.accept?.map((a) => a.toLowerCase().replace(/^\./, ""));
  const items = (library?.items ?? []).filter((item) => {
    if (request?.kind === "image" && item.kind !== "image") return false;
    if (accept?.length && !accept.includes(item.ext)) return false;
    return !query || normalize(item.name).includes(normalize(query));
  });

  const confirm = (item?: MediaItem) => onClose(item?.publicPath ?? selected);

  return (
    <Dialog open={Boolean(request)} onOpenChange={(open) => !open && onClose(null)}>
      <DialogContent className="flex h-[min(88dvh,760px)] flex-col sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{request?.kind === "image" ? "Choisir une image" : "Choisir un fichier"}</DialogTitle>
          <DialogDescription>Sélectionnez un média existant ou déposez-en un nouveau : il sera optimisé automatiquement.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2 px-5 pb-3 sm:flex-row">
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher un média…"
            leading={<Search />}
            aria-label="Rechercher un média"
            className="sm:max-w-xs"
            autoFocus
          />
          <Button onClick={() => fileInput.current?.click()} loading={busy} className="sm:ml-auto">
            <UploadCloud /> Envoyer un fichier
          </Button>
          <input
            ref={fileInput}
            type="file"
            multiple
            className="hidden"
            accept={request?.kind === "image" ? "image/*" : accept?.map((a) => `.${a}`).join(",")}
            onChange={(e) => {
              if (e.target.files?.length) void onFiles(Array.from(e.target.files));
              e.target.value = "";
            }}
          />
        </div>
        <div
          className={cn("relative min-h-0 flex-1 overflow-y-auto border-t border-border px-5 py-4 scrollbar-thin", dragging && "bg-accent-soft")}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void onFiles(Array.from(e.dataTransfer.files));
          }}
        >
          {error ? (
            <p className="text-sm text-danger">{error}</p>
          ) : !library ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
              {Array.from({ length: 10 }, (_, i) => (
                <Skeleton key={i} className="aspect-square rounded-lg" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <EmptyState size="sm" illustration="media" title={query ? "Aucun résultat" : "Aucun média"} description={query ? `Rien ne correspond à « ${query} ».` : "Déposez vos fichiers ici."} />
          ) : (
            <div role="listbox" aria-label="Médias" className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
              {items.slice(0, 120).map((item) => {
                const isSelected = selected === item.publicPath;
                return (
                  <button
                    key={item.path}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => setSelected(item.publicPath)}
                    onDoubleClick={() => confirm(item)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        confirm(item);
                      }
                    }}
                    data-focus-ring
                    className={cn(
                      "group relative overflow-hidden rounded-lg text-left ring-1 ring-border transition-shadow focus-ring",
                      isSelected ? "ring-2 ring-accent" : "hover:ring-border-strong",
                    )}
                  >
                    <MediaThumb item={item} className="aspect-square" />
                    <span className="block truncate border-t border-border bg-surface px-2 py-1.5 text-xs">{item.name}</span>
                    {isSelected && (
                      <span className="absolute top-2 right-2 grid size-5 place-items-center rounded-full bg-accent text-accent-foreground shadow-sm">
                        <Check className="size-3" strokeWidth={3} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
          {items.length > 120 && (
            <p className="mt-4 text-center text-xs text-muted">{items.length - 120} autres médias : affinez la recherche.</p>
          )}
          {busy && (
            <div className="absolute inset-x-0 bottom-3 mx-auto flex w-fit items-center gap-2 rounded-full bg-surface px-3 py-1.5 text-sm shadow-md ring-1 ring-border">
              <Spinner /> Optimisation et envoi…
            </div>
          )}
        </div>
        <DialogFooter className="mt-0">
          <Button onClick={() => onClose(null)}>Annuler</Button>
          <Button variant="primary" disabled={!selected} onClick={() => confirm()}>
            Choisir
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
