"use client";

import * as React from "react";
import { renewPreviewTokenAction } from "@/server/actions/preview";

export type PagePreview = { src: string; prefix: string; base: string; pagePath: string; expiresAt: number };

/** Renouvellement un peu avant l'expiration : les minuteries d'un onglet en arrière-plan sont ralenties. */
const MARGIN = 5 * 60 * 1000;
/** Délai minimal entre deux renouvellements (horloge locale en avance : le serveur rend encore le même jeton). */
const RETRY = 60 * 1000;

/**
 * Jeton d'aperçu de courte durée (1 à 2 h, voir services/preview.ts) : renouvelé tant que l'écran
 * d'édition reste ouvert, et dès le retour sur un onglet resté en arrière-plan. L'aperçu se recharge
 * alors une fois ; le pont lui renvoie les valeurs en cours, aucune saisie n'est perdue.
 */
export function usePreviewToken(siteSlug: string, preview: PagePreview | null): PagePreview | null {
  // `from` : jeton d'origine auquel s'applique le renouvellement (une autre page repart de zéro).
  const [fresh, setFresh] = React.useState<{ from: string; prefix: string; expiresAt: number } | null>(null);
  const renewed = fresh && preview && fresh.from === preview.prefix ? fresh : null;
  const expiresAt = renewed?.expiresAt ?? preview?.expiresAt;
  const origin = preview?.prefix;

  React.useEffect(() => {
    if (!origin || !expiresAt) return;
    let cancelled = false;
    const renew = async () => {
      const result = await renewPreviewTokenAction(siteSlug);
      if (!cancelled && result.ok) setFresh({ from: origin, ...result.data });
    };
    const timer = window.setTimeout(() => void renew(), Math.max(expiresAt - MARGIN - Date.now(), renewed ? RETRY : 0));
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() >= expiresAt - MARGIN) void renew();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [siteSlug, origin, expiresAt, renewed]);

  return React.useMemo(() => {
    if (!preview || !renewed || renewed.prefix === preview.prefix) return preview;
    const swap = (url: string) => url.replace(preview.prefix, renewed.prefix);
    return { ...preview, prefix: renewed.prefix, base: swap(preview.base), src: swap(preview.src), expiresAt: renewed.expiresAt };
  }, [preview, renewed]);
}
