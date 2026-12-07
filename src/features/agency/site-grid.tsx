"use client";

import * as React from "react";
import { AnimatePresence, motion } from "motion/react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { EmptyState } from "@/components/app/empty-state";
import { t } from "@/lib/i18n";

function normalize(value: string) {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Grille des sites avec recherche instantanée (nom, adresse). */
export function SiteGrid({
  items,
  cards,
  toolbar,
}: {
  items: Array<{ slug: string; name: string; url: string | null }>;
  cards: Record<string, React.ReactNode>;
  toolbar?: React.ReactNode;
}) {
  const [query, setQuery] = React.useState("");
  const inputRef = React.useRef<HTMLInputElement>(null);
  const q = normalize(query.trim());
  const visible = items.filter((item) => !q || normalize(`${item.name} ${item.url ?? ""} ${item.slug}`).includes(q));

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/" && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("home.searchPlaceholder")}
          aria-label={t("home.searchPlaceholder")}
          leading={<Search />}
          trailing={<Kbd className="mr-1 max-sm:hidden">/</Kbd>}
          className="sm:max-w-xs"
          type="search"
        />
        <div className="flex items-center gap-2 sm:ml-auto">{toolbar}</div>
      </div>
      {visible.length === 0 ? (
        <EmptyState illustration="search" size="sm" title="Aucun résultat" description={t("home.noResults", { query })} />
      ) : (
        <motion.ul layout className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <AnimatePresence initial={false}>
            {visible.map((item, index) => (
              <motion.li
                key={item.slug}
                layout
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0, transition: { delay: Math.min(index, 8) * 0.03 } }}
                exit={{ opacity: 0, scale: 0.98 }}
              >
                {cards[item.slug]}
              </motion.li>
            ))}
          </AnimatePresence>
        </motion.ul>
      )}
    </div>
  );
}
