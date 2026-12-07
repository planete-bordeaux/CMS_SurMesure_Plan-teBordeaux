"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { ChevronRight, FileText, Layers, Search, X } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { foldText, groupEntries } from "@/lib/content/groups";
import { cn } from "@/lib/utils";
import { NavItem } from "./nav-item";
import type { SidebarEntry } from "./site-sidebar";

/** Au-delà, la navigation propose un filtre et replie les groupes qui ne contiennent pas la page ouverte. */
const MANY = 12;

const storageKey = (slug: string) => `triaina-nav-groups:${slug}`;

function readOpen(slug: string): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(storageKey(slug)) ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
}

function Entries({ entries, onNavigate, indent = false }: { entries: SidebarEntry[]; onNavigate?: () => void; indent?: boolean }) {
  return (
    <div className={cn("space-y-0.5", indent && "ml-3 border-l border-(--rail-border) pl-2")}>
      {entries.map((entry) => (
        <NavItem key={entry.name} href={entry.href} icon={entry.type === "collection" ? Layers : FileText} onNavigate={onNavigate} title={entry.label}>
          {entry.label}
        </NavItem>
      ))}
    </div>
  );
}

function GroupBlock({
  id,
  title,
  count,
  open,
  onOpenChange,
  children,
  nested = false,
}: {
  id: string;
  title: string;
  count: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
  nested?: boolean;
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpenChange} data-group={id}>
      <CollapsibleTrigger
        data-focus-ring
        className={cn(
          "group/g flex h-8 w-full items-center gap-1.5 rounded-lg px-2 text-left text-sm text-(--rail-text) transition-colors hover:bg-(--rail-hover) focus-ring max-lg:h-10",
          nested && "h-7 text-[13px]",
        )}
      >
        <ChevronRight className={cn("size-3.5 shrink-0 text-(--rail-muted) transition-transform duration-150", open && "rotate-90")} />
        <span className="min-w-0 flex-1 truncate font-semibold" title={title}>
          {title}
        </span>
        <span className="rounded-full bg-(--rail-hover) px-1.5 text-[11px] font-medium text-(--rail-muted) tabular-nums">{count}</span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="pt-0.5 pb-1">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * Navigation des contenus d'un site : à plat si le site a peu de contenus, sinon regroupés (`group` dans la
 * config), repliables, avec un filtre. L'état ouvert/fermé est mémorisé par site dans ce navigateur.
 */
export function ContentNav({ entries, siteSlug, onNavigate }: { entries: SidebarEntry[]; siteSlug: string; onNavigate?: () => void }) {
  const pathname = usePathname();
  const [query, setQuery] = React.useState("");
  const [stored, setStored] = React.useState<Record<string, boolean>>({});
  React.useEffect(() => setStored(readOpen(siteSlug)), [siteSlug]);

  const q = foldText(query.trim());
  const filtered = q ? entries.filter((entry) => foldText(`${entry.label} ${entry.group ?? ""}`).includes(q)) : entries;
  const tree = React.useMemo(() => groupEntries(filtered), [filtered]);
  const many = entries.length > MANY;

  const activeEntry = entries.find((entry) => pathname === entry.href || pathname.startsWith(`${entry.href}/`));
  const activeParts = (activeEntry?.group ?? "").split(/\s*\/\s*/).filter(Boolean);
  const isOpen = (id: string, containsActive: boolean) => {
    if (q) return true;
    if (id in stored) return stored[id]!;
    return containsActive || !many;
  };
  const setOpen = (id: string, open: boolean) => {
    setStored((prev) => {
      const next = { ...prev, [id]: open };
      try {
        localStorage.setItem(storageKey(siteSlug), JSON.stringify(next));
      } catch {
        // Stockage indisponible : l'état vaut pour cet écran seulement.
      }
      return next;
    });
  };

  return (
    <div className="space-y-1">
      {many && (
        <div className="relative px-0.5 pb-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-[60%] text-subtle" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filtrer les contenus…"
            aria-label="Filtrer les contenus"
            className="h-8 w-full rounded-lg border border-(--rail-border) bg-(--rail-field) pr-7 pl-8 text-[13px] text-(--rail-text) placeholder:text-(--rail-muted) focus-ring max-lg:h-10"
          />
          {query && (
            <button type="button" aria-label="Effacer le filtre" onClick={() => setQuery("")} className="absolute top-1/2 right-2 -translate-y-[60%] text-subtle hover:text-foreground">
              <X className="size-3.5" />
            </button>
          )}
        </div>
      )}
      {filtered.length === 0 && (
        <p className="px-2.5 py-2 text-xs text-subtle" role="status">
          Aucun contenu ne correspond.
        </p>
      )}
      {tree.loose.length > 0 && <Entries entries={tree.loose} onNavigate={onNavigate} />}
      {tree.groups.map((group) => {
        const gid = group.title;
        const containsActive = activeParts[0] === group.title;
        return (
          <GroupBlock key={gid} id={gid} title={group.title} count={group.count} open={isOpen(gid, containsActive)} onOpenChange={(open) => setOpen(gid, open)}>
            {group.entries.length > 0 && <Entries entries={group.entries} onNavigate={onNavigate} indent />}
            {group.children.map((child) => {
              const cid = `${group.title}/${child.title}`;
              return (
                <div key={cid} className="ml-3 border-l border-(--rail-border) pl-1.5">
                  <GroupBlock id={cid} title={child.title} count={child.entries.length} open={isOpen(cid, containsActive && activeParts[1] === child.title)} onOpenChange={(open) => setOpen(cid, open)} nested>
                    <Entries entries={child.entries} onNavigate={onNavigate} indent />
                  </GroupBlock>
                </div>
              );
            })}
          </GroupBlock>
        );
      })}
    </div>
  );
}
