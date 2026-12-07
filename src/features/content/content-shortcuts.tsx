"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarRange, FileText, Image as ImageIcon, Layers, Search, Settings2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type ShortcutItem = {
  key: string;
  label: string;
  href: string;
  /** Texte secondaire (description du contenu, nombre d'éléments…). */
  hint: string;
  group: "seasonal" | "pages" | "collection" | "media";
  /** Groupe déclaré par la config du site (`group:`) : remplace le classement par défaut. */
  section?: string;
  count?: number;
};

const GROUPS: Array<{ id: ShortcutItem["group"]; title: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "seasonal", title: "Pages saisonnières", icon: CalendarRange },
  { id: "pages", title: "Pages et réglages", icon: Settings2 },
  { id: "collection", title: "Collections", icon: Layers },
  { id: "media", title: "Médias", icon: ImageIcon },
];

const norm = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Au-delà, un groupe est replié derrière « Afficher les autres ». */
const CAP = 12;

const sectionOf = (item: ShortcutItem) => item.section ?? GROUPS.find((g) => g.id === item.group)!.title;

/** Tous les contenus du site, groupés et filtrables : lignes compactes plutôt qu'un mur de cartes. */
export function ContentShortcuts({ items, placeholder, emptyLabel }: { items: ShortcutItem[]; placeholder: string; emptyLabel: string }) {
  const [query, setQuery] = React.useState("");
  const [section, setSection] = React.useState<string | "all">("all");
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set());
  const q = norm(query.trim());
  const visible = items.filter((item) => (section === "all" || sectionOf(item) === section) && (!q || norm(`${item.label} ${item.hint} ${item.section ?? ""}`).includes(q)));
  // Sections dans l'ordre de première apparition (groupes de la config, sinon classement par défaut).
  const sections = [...new Set(items.map(sectionOf))];
  const countOf = (title: string) => items.filter((item) => sectionOf(item) === title).length;
  const iconOf = (title: string) => {
    const first = items.find((item) => sectionOf(item) === title)!;
    return GROUPS.find((g) => g.id === first.group)!.icon;
  };

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="w-full sm:max-w-xs">
          <Input type="search" aria-label={placeholder} placeholder={placeholder} value={query} onChange={(event) => setQuery(event.target.value)} leading={<Search />} />
        </div>
        {sections.length > 1 && sections.length <= 10 && (
          <div role="radiogroup" aria-label="Type de contenu" className="flex flex-wrap gap-1">
            {[{ id: "all", title: "Tout", count: items.length }, ...sections.map((title) => ({ id: title, title, count: countOf(title) }))].map((chip) => (
              <button
                key={chip.id}
                type="button"
                role="radio"
                aria-checked={section === chip.id}
                onClick={() => setSection(chip.id)}
                data-focus-ring
                className="flex h-8 items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-xs font-medium text-muted transition-colors hover:border-border-strong hover:text-foreground focus-ring aria-checked:border-[#bf1818] aria-checked:bg-[#bf1818] aria-checked:text-white max-sm:h-10"
              >
                {chip.title}
                <span className="tabular-nums opacity-70">{chip.count}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {visible.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border-strong px-4 py-8 text-center text-sm text-muted" role="status">
          {emptyLabel}
        </p>
      ) : (
        <div className="space-y-7">
          {sections.map((title, index) => {
            const all = visible.filter((item) => sectionOf(item) === title);
            if (!all.length) return null;
            // Un grand groupe n'affiche que ses premiers contenus, sauf recherche, filtre de type ou dépliage.
            const capped = all.length > CAP && !q && section === "all" && !expanded.has(title);
            const rows = capped ? all.slice(0, CAP) : all;
            const Icon = iconOf(title);
            const id = `grp-${index}`;
            return (
              <section key={title} aria-labelledby={id}>
                <h3 id={id} className="mb-2 flex items-center gap-2 text-sm font-semibold tracking-[-0.01em]">
                  <Icon className="size-4 text-[#bf1818] dark:text-[#f4a0a7]" />
                  {title}
                  <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs font-normal text-muted tabular-nums">{all.length}</span>
                </h3>
                <ul className="grid gap-x-3 sm:grid-cols-2 lg:grid-cols-3 [&>li]:border-b [&>li]:border-border">
                  {rows.map((item) => (
                    <li key={item.key}>
                      <Link
                        href={item.href}
                        data-focus-ring
                        className={cn("group flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors focus-ring hover:bg-[#bf1818]/[0.06]")}
                      >
                        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#bf1818]/10 text-[#bf1818] transition-colors group-hover:bg-[#bf1818] group-hover:text-white dark:text-[#f4a0a7]">
                          {item.group === "media" ? <ImageIcon className="size-4" /> : item.group === "collection" ? <Layers className="size-4" /> : <FileText className="size-4" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium" title={item.label}>
                            {item.label}
                          </span>
                          <span className="block truncate text-xs text-muted">{item.hint}</span>
                        </span>
                        <ArrowUpRight className="size-4 shrink-0 text-subtle opacity-0 transition-opacity group-hover:opacity-100 max-lg:opacity-60" />
                      </Link>
                    </li>
                  ))}
                </ul>
                {capped && (
                  <button
                    type="button"
                    onClick={() => setExpanded((prev) => new Set(prev).add(title))}
                    data-focus-ring
                    className="mt-2 rounded-md px-2 py-1 text-sm text-accent-text hover:underline focus-ring"
                  >
                    Afficher les {all.length - CAP} autres
                  </button>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
