"use client";

import * as React from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Barre de progression fine en haut de l'écran : un clic sur un lien interne
 * donne un retour visuel immédiat, jusqu'à l'affichage de la page suivante.
 */
function Progress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [state, setState] = React.useState<"idle" | "loading" | "done">("idle");
  const [width, setWidth] = React.useState(0);
  const timer = React.useRef<ReturnType<typeof setInterval> | null>(null);

  const start = React.useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    setState("loading");
    setWidth(12);
    // Avance de plus en plus lentement, sans jamais atteindre la fin toute seule.
    timer.current = setInterval(() => setWidth((w) => (w < 90 ? w + (90 - w) * 0.08 : w)), 180);
  }, []);

  React.useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname.startsWith("/api/")) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      start();
    };
    const onStart = () => start();
    document.addEventListener("click", onClick);
    window.addEventListener("triaina:navigation-start", onStart);
    return () => {
      document.removeEventListener("click", onClick);
      window.removeEventListener("triaina:navigation-start", onStart);
    };
  }, [start]);

  // Nouvelle page affichée : on termine la barre.
  React.useEffect(() => {
    if (timer.current) clearInterval(timer.current);
    setState((s) => (s === "loading" ? "done" : s));
    setWidth((w) => (w > 0 ? 100 : 0));
    const reset = setTimeout(() => {
      setState("idle");
      setWidth(0);
    }, 350);
    return () => clearTimeout(reset);
  }, [pathname, searchParams]);

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-0.5"
      style={{ opacity: state === "idle" ? 0 : 1, transition: "opacity 200ms ease" }}
    >
      <div
        className="h-full bg-accent shadow-[0_0_10px_var(--accent)]"
        style={{ width: `${width}%`, transition: "width 200ms cubic-bezier(0.22, 1, 0.36, 1)" }}
      />
    </div>
  );
}

export function NavigationProgress() {
  return (
    <React.Suspense fallback={null}>
      <Progress />
    </React.Suspense>
  );
}

/** À appeler avant un router.push() pour afficher la progression. */
export function startNavigationProgress() {
  window.dispatchEvent(new CustomEvent("triaina:navigation-start"));
}
