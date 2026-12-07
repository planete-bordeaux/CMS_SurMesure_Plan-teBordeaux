"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ChevronRight, CircleAlert, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field } from "@/components/app/field";
import { EmptyState } from "@/components/app/empty-state";
import { createEntryAction } from "@/server/actions/content";
import type { EntryRow } from "@/server/services/content";
import { entryHref } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { formatDateTime, formatRelative, t, tn } from "@/lib/i18n";

type Column = { path: string; label: string; type: string };

function normalize(value: unknown) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

function Cell({ value, type }: { value: string | number | boolean | null; type: string }) {
  if (value === null || value === "") return <span className="text-subtle">—</span>;
  if (typeof value === "boolean") return value ? <Badge variant="success">{t("common.yes")}</Badge> : <Badge>{t("common.no")}</Badge>;
  if (type === "number") return <span className="tabular-nums">{new Intl.NumberFormat("fr-FR").format(Number(value))}</span>;
  if (type === "color") {
    return (
      <span className="inline-flex items-center gap-2">
        <span className="size-3.5 rounded-full ring-1 ring-border" style={{ background: String(value) }} />
        <span className="font-mono text-xs">{String(value)}</span>
      </span>
    );
  }
  return <span className="line-clamp-1 text-muted">{String(value)}</span>;
}

export function CollectionTable({
  siteSlug,
  entry,
  rows,
  locales,
  defaultLocale,
  columns: columnDefs,
  canWrite,
}: {
  siteSlug: string;
  entry: { name: string; label: string; localized: boolean; create: boolean; sort?: string; order: "asc" | "desc" };
  rows: EntryRow[];
  locales: string[];
  defaultLocale?: string;
  columns: Column[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [query, setQuery] = React.useState("");
  const locale = searchParams.get("langue") ?? (locales.length > 1 ? (defaultLocale ?? "all") : "all");
  const [sorting, setSorting] = React.useState<SortingState>(entry.sort ? [{ id: "sort", desc: entry.order === "desc" }] : []);
  const searchRef = React.useRef<HTMLInputElement>(null);
  const [creating, setCreating] = React.useState(false);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/" && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement) && !(e.target as HTMLElement).isContentEditable) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const data = React.useMemo(() => (locale === "all" ? rows : rows.filter((r) => r.locale === locale)), [rows, locale]);

  const columns = React.useMemo<ColumnDef<EntryRow>[]>(() => {
    const defs: ColumnDef<EntryRow>[] = [
      {
        id: "label",
        header: columnDefs[0]?.label ?? t("common.notFound"),
        accessorFn: (row) => row.label,
        sortingFn: (a, b) => a.original.label.localeCompare(b.original.label, "fr", { numeric: true }),
        cell: ({ row }) => (
          <div className="flex min-w-0 items-center gap-2">
            {row.original.error && <CircleAlert className="size-4 shrink-0 text-danger" aria-label={t("list.error")} />}
            <Link
              href={entryHref(siteSlug, { name: entry.name, type: "collection", localized: entry.localized }, { locale: row.original.locale, slug: row.original.slug })}
              className="truncate font-medium after:absolute after:inset-0 focus-visible:outline-none"
            >
              {row.original.label}
            </Link>
            {locales.length > 1 && locale === "all" && row.original.locale && (
              <Badge variant="outline" className="uppercase">
                {row.original.locale}
              </Badge>
            )}
          </div>
        ),
      },
      ...columnDefs.slice(1).map<ColumnDef<EntryRow>>((col) => ({
        id: `col:${col.path}`,
        header: col.label,
        accessorFn: (row) => row.columns[col.path] ?? null,
        sortingFn: (a, b, id) => {
          const x = a.getValue(id) as string | number | null;
          const y = b.getValue(id) as string | number | null;
          if (typeof x === "number" && typeof y === "number") return x - y;
          return String(x ?? "").localeCompare(String(y ?? ""), "fr", { numeric: true });
        },
        cell: ({ getValue }) => <Cell value={getValue() as string | number | boolean | null} type={col.type} />,
        meta: { className: "max-md:hidden" },
      })),
      {
        id: "updated",
        header: t("list.modified"),
        accessorFn: (row) => row.updatedAt ?? "",
        cell: ({ row }) =>
          row.original.updatedAt ? (
            <span className="flex items-center justify-end gap-2 whitespace-nowrap text-xs text-muted md:justify-start" title={formatDateTime(row.original.updatedAt)}>
              {row.original.updatedBy && <Avatar name={row.original.updatedBy} size={20} className="max-sm:hidden" />}
              {formatRelative(row.original.updatedAt)}
            </span>
          ) : (
            <span className="text-subtle">—</span>
          ),
        meta: { className: "w-40 text-right md:text-left" },
      },
    ];
    if (entry.sort) {
      defs.push({ id: "sort", accessorFn: (row) => row.sortValue, enableHiding: true, header: "", cell: () => null, meta: { hidden: true } });
    }
    return defs;
  }, [columnDefs, entry, siteSlug, locales.length, locale]);

  const table = useReactTable({
    data,
    columns,
    state: { sorting, globalFilter: query, columnVisibility: { sort: false } },
    onSortingChange: setSorting,
    globalFilterFn: (row, _columnId, value: string) => {
      const needle = normalize(value.trim());
      if (!needle) return true;
      return normalize([row.original.label, row.original.slug, ...Object.values(row.original.columns)].join(" ")).includes(needle);
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });

  const setLocale = (value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("langue", value);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  const visibleRows = table.getRowModel().rows;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Input
          ref={searchRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("list.search", { label: entry.label.toLowerCase() })}
          aria-label={t("list.search", { label: entry.label.toLowerCase() })}
          leading={<Search />}
          trailing={<Kbd className="mr-1 max-sm:hidden">/</Kbd>}
          className="sm:w-80"
        />
        <div className="flex items-center gap-3 sm:contents">
        {locales.length > 1 && (
          <div role="radiogroup" aria-label={t("list.allLocales")} className="inline-flex h-8 items-center gap-0.5 self-start rounded-lg bg-surface-2 p-0.5 ring-1 ring-border ring-inset max-sm:h-10">
            {["all", ...locales].map((value) => (
              <button
                key={value}
                role="radio"
                aria-checked={locale === value}
                onClick={() => setLocale(value)}
                data-focus-ring
                className="h-7 rounded-md px-2.5 text-sm font-medium text-muted transition-all duration-150 focus-ring hover:text-foreground aria-checked:bg-surface aria-checked:text-foreground aria-checked:shadow-sm max-sm:h-9"
              >
                {value === "all" ? t("common.all") : value.toUpperCase()}
              </button>
            ))}
          </div>
        )}
        <div className="ml-auto flex items-center gap-3">
          <span className="text-xs text-subtle tabular-nums max-sm:hidden">{tn("list.count", visibleRows.length)}</span>
          {entry.create && canWrite && (
            <Button variant="primary" onClick={() => setCreating(true)} className="max-sm:h-10">
              <Plus /> {t("list.create")}
            </Button>
          )}
        </div>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border-strong bg-surface">
          <EmptyState
            illustration="content"
            title={t("list.emptyTitle")}
            description={t("list.emptyText")}
            action={
              entry.create &&
              canWrite && (
                <Button variant="primary" onClick={() => setCreating(true)}>
                  <Plus /> {t("list.createTitle")}
                </Button>
              )
            }
          />
        </div>
      ) : visibleRows.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface">
          <EmptyState size="sm" illustration="search" title="Aucun résultat" description={t("list.noResults", { query })} />
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-xs">
          <Table>
            <TableHeader>
              {table.getHeaderGroups().map((group) => (
                <TableRow key={group.id} className="hover:bg-transparent">
                  {group.headers.map((header) => {
                    const meta = header.column.columnDef.meta as { className?: string } | undefined;
                    const sorted = header.column.getIsSorted();
                    return (
                      <TableHead
                        key={header.id}
                        className={meta?.className}
                        aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none"}
                      >
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          data-focus-ring
                          className="inline-flex items-center gap-1 rounded-sm transition-colors hover:text-foreground focus-ring"
                          title={sorted === "asc" ? t("list.sortDesc") : t("list.sortAsc")}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {sorted === "asc" ? <ArrowUp className="size-3" /> : sorted === "desc" ? <ArrowDown className="size-3" /> : null}
                        </button>
                      </TableHead>
                    );
                  })}
                  <TableHead className="w-8" aria-hidden />
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {visibleRows.map((row) => (
                <TableRow key={row.id} className="group relative cursor-pointer focus-within:bg-surface-2/60">
                  {row.getVisibleCells().map((cell) => {
                    const meta = cell.column.columnDef.meta as { className?: string } | undefined;
                    return (
                      <TableCell key={cell.id} className={cn(meta?.className, cell.column.id === "label" && "max-w-[min(420px,60vw)]")}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </TableCell>
                    );
                  })}
                  <TableCell className="w-8 pr-3 text-subtle">
                    <ChevronRight className="size-4 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-muted" />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <CreateEntryDialog
        open={creating}
        onOpenChange={setCreating}
        siteSlug={siteSlug}
        entry={entry}
        locales={locales}
        defaultLocale={locale !== "all" ? locale : defaultLocale}
      />
    </div>
  );
}

function CreateEntryDialog({
  open,
  onOpenChange,
  siteSlug,
  entry,
  locales,
  defaultLocale,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  siteSlug: string;
  entry: { name: string; label: string; localized: boolean };
  locales: string[];
  defaultLocale?: string;
}) {
  const router = useRouter();
  const [title, setTitle] = React.useState("");
  const [locale, setLocale] = React.useState(defaultLocale ?? locales[0]);
  const [error, setError] = React.useState<string>();
  const [pending, startTransition] = React.useTransition();

  React.useEffect(() => {
    if (open) {
      setTitle("");
      setError(undefined);
      setLocale(defaultLocale ?? locales[0]);
    }
  }, [open, defaultLocale, locales]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const result = await createEntryAction(siteSlug, { entryName: entry.name, title, locale: entry.localized ? locale : undefined });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success(`« ${title} » créé`);
      onOpenChange(false);
      const slug = result.data.path.split("/").pop()!.replace(/\.[a-z]+$/, "");
      router.push(entryHref(siteSlug, { name: entry.name, type: "collection", localized: entry.localized }, { locale, slug }));
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{t("list.createTitle")}</DialogTitle>
            <DialogDescription>{entry.label}</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4 pb-4">
            <Field id="new-title" label={t("list.createLabel")} error={error} required>
              <Input id="new-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("list.createPlaceholder")} autoFocus required maxLength={120} />
            </Field>
            {entry.localized && locales.length > 1 && (
              <Field id="new-locale" label={t("list.createLocale")}>
                <Select value={locale} onValueChange={setLocale}>
                  <SelectTrigger id="new-locale">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {locales.map((l) => (
                      <SelectItem key={l} value={l}>
                        {l.toUpperCase()}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" variant="primary" loading={pending} disabled={!title.trim()}>
              {t("common.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
