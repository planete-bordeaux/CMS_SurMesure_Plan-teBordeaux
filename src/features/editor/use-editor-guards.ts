"use client";

import * as React from "react";
import type { Values } from "@/lib/content/values";

/** Brouillon local : sauvegarde automatique dans le navigateur tant que ce n'est pas enregistré. */
export type Draft = { baseSha: string | null; base: Values; values: Values; at: number };

export function draftKey(siteSlug: string, path: string) {
  return `triaina:draft:${siteSlug}:${path}`;
}

export function readDraft(key: string): Draft | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Draft) : null;
  } catch {
    return null;
  }
}

export function clearDraft(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {}
}

export function useAutoDraft(key: string, enabled: boolean, draft: () => Omit<Draft, "at">, deps: unknown[]) {
  React.useEffect(() => {
    if (!enabled) return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(key, JSON.stringify({ ...draft(), at: Date.now() }));
      } catch {}
    }, 600);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, ...deps]);
}

/**
 * Alerte si on quitte avec des modifications non enregistrées :
 * fermeture / rechargement de l'onglet, et clics sur les liens internes.
 */
export function useUnsavedGuard(dirty: boolean, onBlockedNavigation: (href: string) => void) {
  const dirtyRef = React.useRef(dirty);
  dirtyRef.current = dirty;
  const callback = React.useRef(onBlockedNavigation);
  callback.current = onBlockedNavigation;

  React.useEffect(() => {
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    const onClick = (e: MouseEvent) => {
      if (!dirtyRef.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download") || anchor.dataset.allowLeave !== undefined) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      e.preventDefault();
      e.stopPropagation();
      callback.current(url.pathname + url.search + url.hash);
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, []);
}

/** ⌘S / Ctrl+S */
export function useSaveShortcut(onSave: () => void) {
  const ref = React.useRef(onSave);
  ref.current = onSave;
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        ref.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
