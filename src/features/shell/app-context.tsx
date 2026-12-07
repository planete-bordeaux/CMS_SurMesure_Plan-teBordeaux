"use client";

import * as React from "react";
import type { Role } from "@/lib/security/permissions";

/** Données partagées par l'application connectée (palette ⌘K, sélecteur de site…). */
export type ShellSite = { slug: string; name: string; url: string | null; logoUrl: string | null; accentColor: string | null; role: Role };
export type ShellContext = { actor: { id: string; name: string; email: string }; sites: ShellSite[]; isAgency: boolean };

const Context = React.createContext<ShellContext | null>(null);

export function AppContextProvider({ value, children }: { value: ShellContext; children: React.ReactNode }) {
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useAppContext() {
  const value = React.useContext(Context);
  if (!value) throw new Error("useAppContext doit être utilisé dans l'application connectée.");
  return value;
}

/** Ouvre la palette de commandes (écoutée par CommandPalette). */
export function openCommandPalette() {
  window.dispatchEvent(new CustomEvent("triaina:command-palette"));
}
