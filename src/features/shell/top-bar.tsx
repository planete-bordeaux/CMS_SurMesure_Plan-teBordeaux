"use client";

import Link from "next/link";
import { Search } from "lucide-react";
import { Logo } from "@/components/app/logo";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { UserMenu } from "@/components/app/user-menu";
import { openCommandPalette, useAppContext } from "./app-context";

/** Barre supérieure de l'accueil agence. */
export function TopBar() {
  const { actor } = useAppContext();
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-[color-mix(in_oklab,var(--background)_85%,transparent)] backdrop-blur-lg">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 sm:px-6">
        <Link href="/" className="rounded-md focus-ring" data-focus-ring aria-label="Accueil">
          <Logo />
        </Link>
        <div className="ml-auto flex items-center gap-1.5">
          <Button variant="ghost" onClick={openCommandPalette} className="gap-2 text-muted max-sm:size-10 max-sm:px-0">
            <Search />
            <span className="max-sm:sr-only">Rechercher</span>
            <Kbd className="max-sm:hidden">⌘K</Kbd>
          </Button>
          <UserMenu user={actor} compact />
        </div>
      </div>
    </header>
  );
}
