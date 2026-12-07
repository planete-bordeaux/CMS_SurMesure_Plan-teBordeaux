"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowUpRight,
  FileText,
  History,
  Image as ImageIcon,
  LayoutGrid,
  Layers,
  LogOut,
  Monitor,
  Moon,
  Settings,
  Sun,
  Users,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Badge } from "@/components/ui/badge";
import { Kbd } from "@/components/ui/kbd";
import { Spinner } from "@/components/ui/spinner";
import { SiteAvatar } from "@/components/app/site-avatar";
import { applyTheme } from "@/components/app/theme-switcher";
import { signOut } from "@/server/actions/auth";
import type { SearchPayload } from "@/server/services/search";
import { useAppContext } from "./app-context";
import { startNavigationProgress } from "@/components/app/navigation-progress";

/** Extrait autour du terme recherché (« … au bord du lac, l'hôtel … »). */
function snippet(text: string, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return "";
  const index = text.toLowerCase().indexOf(q);
  if (index === -1) return "";
  const start = Math.max(0, index - 40);
  return `${start > 0 ? "…" : ""}${text.slice(start, index + q.length + 60)}${index + q.length + 60 < text.length ? "…" : ""}`;
}

/**
 * Palette de commandes ⌘K : aller à une page, un réglage, un média,
 * rechercher dans tout le contenu du site courant, changer de thème.
 */
export function CommandPalette() {
  const { sites } = useAppContext();
  const router = useRouter();
  const pathname = usePathname();
  const siteSlug = pathname.match(/^\/sites\/([a-z0-9-]+)/)?.[1];
  const currentSite = sites.find((s) => s.slug === siteSlug);

  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [data, setData] = React.useState<SearchPayload | null>(null);
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("triaina:command-palette", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("triaina:command-palette", onOpen);
    };
  }, []);

  // Index du site courant, chargé à l'ouverture.
  React.useEffect(() => {
    if (!open || !currentSite) return;
    if (data?.site.slug === currentSite.slug) return;
    setLoading(true);
    fetch(`/api/sites/${currentSite.slug}/recherche`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((payload: SearchPayload | null) => setData(payload))
      .finally(() => setLoading(false));
  }, [open, currentSite, data?.site.slug]);

  React.useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const go = (href: string) => {
    setOpen(false);
    if (href.startsWith("http")) window.open(href, "_blank", "noopener,noreferrer");
    else {
      startNavigationProgress();
      router.push(href);
    }
  };

  const siteData = data && currentSite && data.site.slug === currentSite.slug ? data : null;
  const documents = siteData?.items.filter((i) => i.kind === "document") ?? [];
  const medias = siteData?.items.filter((i) => i.kind === "media") ?? [];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent hideClose className="top-[14vh] p-0 sm:max-w-xl" aria-describedby={undefined}>
        <DialogTitle className="sr-only">Palette de commandes</DialogTitle>
        <Command loop>
          <CommandInput
            value={query}
            onValueChange={setQuery}
            placeholder={currentSite ? `Rechercher dans ${currentSite.name}…` : "Rechercher un site, une action…"}
          />
          <CommandList>
            <CommandEmpty>{loading ? <Spinner className="mx-auto" /> : "Aucun résultat."}</CommandEmpty>

            {siteData && (
              <CommandGroup heading="Aller à">
                <CommandItem value="tableau de bord accueil" onSelect={() => go(`/sites/${siteData.site.slug}`)}>
                  <LayoutGrid /> Tableau de bord
                </CommandItem>
                {siteData.entries.map((entry) => (
                  <CommandItem key={entry.name} value={`${entry.label} ${entry.name}`} onSelect={() => go(entry.href)}>
                    {entry.type === "collection" ? <Layers /> : <FileText />} {entry.label}
                  </CommandItem>
                ))}
                <CommandItem value="médias medias images photos" onSelect={() => go(`/sites/${siteData.site.slug}/medias`)}>
                  <ImageIcon /> Médias
                </CommandItem>
                <CommandItem value="historique versions" onSelect={() => go(`/sites/${siteData.site.slug}/historique`)}>
                  <History /> Historique
                </CommandItem>
                {siteData.canManage && (
                  <>
                    <CommandItem value="membres équipe invitation" onSelect={() => go(`/sites/${siteData.site.slug}/membres`)}>
                      <Users /> Membres
                    </CommandItem>
                    <CommandItem value="réglages paramètres configuration" onSelect={() => go(`/sites/${siteData.site.slug}/reglages`)}>
                      <Settings /> Réglages du site
                    </CommandItem>
                  </>
                )}
                {siteData.site.url && (
                  <CommandItem value="voir le site en ligne" onSelect={() => go(siteData.site.url!)}>
                    <ArrowUpRight /> Voir le site en ligne
                  </CommandItem>
                )}
              </CommandGroup>
            )}

            {documents.length > 0 && (
              <CommandGroup heading="Contenus">
                {documents.map((item) => (
                  <CommandItem
                    key={item.href}
                    value={`${item.title} ${item.subtitle} ${item.locale ?? ""} ${item.href}`}
                    keywords={[item.text]}
                    onSelect={() => go(item.href)}
                    className="h-auto min-h-10 py-2"
                  >
                    <FileText />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate">{item.title}</span>
                        <span className="shrink-0 text-xs text-subtle">{item.subtitle}</span>
                      </span>
                      {query.length > 1 && snippet(item.text, query) && (
                        <span className="mt-0.5 line-clamp-1 text-xs text-muted">{snippet(item.text, query)}</span>
                      )}
                    </span>
                    {item.locale && (
                      <Badge variant="outline" className="uppercase">
                        {item.locale}
                      </Badge>
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {medias.length > 0 && query.length > 0 && (
              <CommandGroup heading="Médias">
                {medias.slice(0, 50).map((item) => (
                  <CommandItem key={item.href} value={`${item.title} média`} keywords={[item.text]} onSelect={() => go(item.href)}>
                    <ImageIcon /> <span className="truncate">{item.title}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            <CommandGroup heading="Sites">
              {sites.map((site) => (
                <CommandItem key={site.slug} value={`site ${site.name} ${site.url ?? ""}`} onSelect={() => go(`/sites/${site.slug}`)}>
                  <SiteAvatar site={site} size={20} className="rounded-md" />
                  {site.name}
                  {site.slug === siteSlug && <span className="ml-auto text-xs text-subtle">Site actuel</span>}
                </CommandItem>
              ))}
              <CommandItem value="tous les sites accueil" onSelect={() => go("/")}>
                <LayoutGrid /> Tous les sites
              </CommandItem>
            </CommandGroup>

            <CommandGroup heading="Préférences">
              <CommandItem value="thème clair" onSelect={() => (applyTheme("light"), setOpen(false))}>
                <Sun /> Thème clair
              </CommandItem>
              <CommandItem value="thème sombre" onSelect={() => (applyTheme("dark"), setOpen(false))}>
                <Moon /> Thème sombre
              </CommandItem>
              <CommandItem value="thème système automatique" onSelect={() => (applyTheme("system"), setOpen(false))}>
                <Monitor /> Thème du système
              </CommandItem>
              <CommandItem value="se déconnecter déconnexion" onSelect={() => void signOut()}>
                <LogOut /> Se déconnecter
              </CommandItem>
            </CommandGroup>
          </CommandList>
          <div className="flex items-center gap-3 border-t border-border px-4 py-2 text-xs text-subtle max-sm:hidden">
            <span className="flex items-center gap-1">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd> naviguer
            </span>
            <span className="flex items-center gap-1">
              <Kbd>↵</Kbd> ouvrir
            </span>
            <span className="flex items-center gap-1">
              <Kbd>Échap</Kbd> fermer
            </span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
