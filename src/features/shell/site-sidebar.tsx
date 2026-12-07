"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  CalendarRange,
  Check,
  ChevronsUpDown,
  History,
  Image as ImageIcon,
  LayoutGrid,
  Search,
  Settings,
  Sparkles,
  Users,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { Logo } from "@/components/app/logo";
import { SiteAvatar } from "@/components/app/site-avatar";
import { UserMenu } from "@/components/app/user-menu";
import { SeasonBadge, type SeasonBadgeData } from "@/components/app/season-badge";
import { ROLE_LABELS, can, type Role } from "@/lib/security/permissions";
import { t } from "@/lib/i18n";
import { openCommandPalette, useAppContext } from "./app-context";
import { openAssistant } from "@/features/assistant/assistant-context";
import { NavItem } from "./nav-item";
import { ContentNav } from "./content-nav";
import { RefreshSiteButton } from "@/features/sites/refresh-site-button";

export type SidebarEntry = { name: string; label: string; type: "collection" | "file"; href: string; group?: string };

export type SidebarProps = {
  site: { slug: string; name: string; url: string | null; previewUrl: string | null; logoUrl: string | null; accentColor: string | null };
  entries: SidebarEntry[];
  role: Role;
  canManage: boolean;
  hasMedia: boolean;
  /** Module « Saisons » actif sur ce site (absent : aucune entrée, aucun badge). */
  seasons?: { badge: SeasonBadgeData | null };
  /** Fenêtre Claude disponible (clé d'API configurée). */
  assistant?: boolean;
  onNavigate?: () => void;
};

function Section({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-0.5">
      {title && <p className="px-2.5 pt-5 pb-1.5 text-[11px] font-semibold tracking-[0.12em] text-(--rail-muted) uppercase">{title}</p>}
      {children}
    </div>
  );
}

export function SiteSidebar({ site, entries, role, canManage, hasMedia, seasons, assistant, onNavigate }: SidebarProps) {
  const { sites, actor } = useAppContext();
  const base = `/sites/${site.slug}`;
  const liveUrl = site.previewUrl ?? site.url;

  return (
    // Barre claire et lisible (marine en thème sombre) ; le bleu Triaina marque la page ouverte.
    <nav aria-label="Navigation du site" className="relative flex h-full flex-col overflow-hidden bg-(--rail) text-(--rail-text)">
      <div className="flex h-14 shrink-0 items-center border-b border-(--rail-border) px-4">
        <Link href="/" onClick={onNavigate} data-focus-ring className="rounded-md focus-ring" aria-label={t("nav.allSites")}>
          <Logo />
        </Link>
      </div>
      <div className="p-3 pb-2">
        <DropdownMenu>
          <DropdownMenuTrigger
            data-focus-ring
            className="flex w-full items-center gap-2.5 rounded-xl bg-surface p-2 text-left shadow-xs ring-1 ring-(--rail-border) transition-colors hover:bg-(--rail-hover) focus-ring"
            aria-label={t("nav.switchSite")}
          >
            <SiteAvatar site={site} size={30} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold tracking-[-0.01em]">{site.name}</span>
              <span className="flex items-center gap-1.5 truncate text-xs text-muted">
                {ROLE_LABELS[role]}
                {seasons?.badge && <SeasonBadge season={seasons.badge} compact className="h-4 bg-transparent px-1 ring-0" />}
              </span>
            </span>
            <ChevronsUpDown className="size-3.5 text-subtle" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuLabel>{t("nav.switchSite")}</DropdownMenuLabel>
            {sites.map((s) => (
              <DropdownMenuItem key={s.slug} asChild>
                <Link href={`/sites/${s.slug}`} onClick={onNavigate}>
                  <SiteAvatar site={s} size={20} className="rounded-md" />
                  <span className="truncate">{s.name}</span>
                  {s.slug === site.slug && <Check className="ml-auto text-foreground!" />}
                </Link>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/" onClick={onNavigate}>
                <LayoutGrid /> {t("nav.allSites")}
              </Link>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <button
          type="button"
          onClick={() => {
            onNavigate?.();
            openCommandPalette();
          }}
          data-focus-ring
          className="mt-2 flex h-9 w-full items-center gap-2 rounded-lg border border-(--rail-border) bg-(--rail-field) px-2.5 text-sm text-(--rail-muted) transition-colors hover:border-(--rail-muted) hover:text-(--rail-text) focus-ring max-lg:h-10"
        >
          <Search className="size-4" />
          <span className="flex-1 text-left">{t("nav.search")}…</span>
          <Kbd>⌘K</Kbd>
        </button>
        {assistant && (
          <button
            type="button"
            onClick={() => {
              onNavigate?.();
              openAssistant();
            }}
            data-focus-ring
            className="mt-2 flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-sm font-medium text-(--rail-text) transition-colors hover:bg-(--rail-hover) focus-ring max-lg:h-10"
          >
            <Sparkles className="size-4 text-accent-text" />
            <span className="flex-1 text-left">{t("assistant.open")}</span>
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 scrollbar-thin">
        <Section>
          <NavItem href={base} icon={LayoutGrid} exact onNavigate={onNavigate}>
            {t("nav.dashboard")}
          </NavItem>
        </Section>
        <Section title={t("nav.content")}>
          <ContentNav entries={entries} siteSlug={site.slug} onNavigate={onNavigate} />
        </Section>
        {seasons && (
          <Section>
            <NavItem href={`${base}/saisons`} icon={CalendarRange} onNavigate={onNavigate}>
              {t("seasons.nav")}
            </NavItem>
          </Section>
        )}
        <Section title={t("nav.library")}>
          {hasMedia && (
            <NavItem href={`${base}/medias`} icon={ImageIcon} onNavigate={onNavigate}>
              {t("nav.media")}
            </NavItem>
          )}
          <NavItem href={`${base}/historique`} icon={History} onNavigate={onNavigate}>
            {t("nav.history")}
          </NavItem>
        </Section>
        {canManage && (
          <Section title={t("nav.administration")}>
            <NavItem href={`${base}/membres`} icon={Users} onNavigate={onNavigate}>
              {t("nav.members")}
            </NavItem>
            <NavItem href={`${base}/reglages`} icon={Settings} onNavigate={onNavigate}>
              {t("nav.settings")}
            </NavItem>
          </Section>
        )}
      </div>

      <div className="space-y-1 border-t border-(--rail-border) p-3">
        {liveUrl && (
          <a
            href={liveUrl}
            target="_blank"
            rel="noreferrer"
            data-focus-ring
            className="flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium text-(--rail-muted) transition-colors hover:bg-(--rail-hover) hover:text-(--rail-text) focus-ring max-lg:h-10"
          >
            <ArrowUpRight className="size-4" />
            {t("common.viewSite")}
          </a>
        )}
        {can(role, "content:write") && (
          <RefreshSiteButton
            siteSlug={site.slug}
            onDone={onNavigate}
            className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium text-(--rail-muted) transition-colors hover:bg-(--rail-hover) hover:text-(--rail-text) max-lg:h-10"
          >
            Actualiser depuis GitHub
          </RefreshSiteButton>
        )}
        <UserMenu user={actor} className="w-full" />
      </div>
    </nav>
  );
}
