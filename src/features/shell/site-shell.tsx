"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { Menu, Search } from "lucide-react";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { SiteAvatar } from "@/components/app/site-avatar";
import { SeasonBadge } from "@/components/app/season-badge";
import { t } from "@/lib/i18n";
import { openCommandPalette } from "./app-context";
import { SiteSidebar, type SidebarProps } from "./site-sidebar";
import { AssistantProvider } from "@/features/assistant/assistant-context";
import { AssistantPanel } from "@/features/assistant/assistant-panel";

/** Cadre d'un site : barre latérale fixe (ordinateur) ou tiroir (téléphone, tablette). */
export function SiteShell({
  children,
  style,
  ...sidebar
}: SidebarProps & { children: React.ReactNode; style?: React.CSSProperties }) {
  const [open, setOpen] = React.useState(false);
  const pathname = usePathname();
  React.useEffect(() => setOpen(false), [pathname]);

  // L'accent du site s'applique aussi aux fenêtres et menus (rendus hors de ce cadre).
  React.useEffect(() => {
    if (!style) return;
    const root = document.documentElement;
    const entries = Object.entries(style) as Array<[string, string]>;
    entries.forEach(([key, value]) => root.style.setProperty(key, value));
    return () => entries.forEach(([key]) => root.style.removeProperty(key));
  }, [style]);

  return (
    <AssistantProvider>
      <div style={style} className="min-h-dvh bg-background lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
        <aside className="sticky top-0 hidden h-dvh border-r border-(--rail-border) lg:block">
          <SiteSidebar {...sidebar} />
        </aside>

        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-[color-mix(in_oklab,var(--background)_85%,transparent)] px-2 backdrop-blur-lg lg:hidden">
          <Button variant="ghost" size="icon-lg" onClick={() => setOpen(true)} aria-label={t("nav.openMenu")}>
            <Menu />
          </Button>
          <SiteAvatar site={sidebar.site} size={26} />
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">{sidebar.site.name}</span>
          {sidebar.seasons?.badge && <SeasonBadge season={sidebar.seasons.badge} />}
          <Button variant="ghost" size="icon-lg" onClick={openCommandPalette} aria-label={t("nav.search")}>
            <Search />
          </Button>
        </header>
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side="left" className="p-0" hideClose aria-describedby={undefined}>
            <SheetTitle className="sr-only">{sidebar.site.name}</SheetTitle>
            <SiteSidebar {...sidebar} onNavigate={() => setOpen(false)} />
          </SheetContent>
        </Sheet>

        <div id="contenu" className="min-w-0">
          {children}
        </div>
        {sidebar.assistant && <AssistantPanel siteSlug={sidebar.site.slug} />}
      </div>
    </AssistantProvider>
  );
}
