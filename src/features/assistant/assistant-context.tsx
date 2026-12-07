"use client";

import * as React from "react";
import type { Operation } from "@/lib/assistant/proposals";

/**
 * Lien entre la fenêtre Claude (une par site, dans la coque des pages) et le document ouvert dans l'éditeur :
 * l'éditeur s'y inscrit pour fournir ses valeurs en cours et appliquer les propositions acceptées.
 */
export type AssistantDocument = {
  docPath: string;
  title: string;
  canWrite: boolean;
  /** Valeurs affichées dans l'éditeur (modifications non enregistrées comprises). */
  getValues: () => unknown;
  /** Élément sélectionné dans l'éditeur (zone de la page ou bloc) : Claude sait ce que « ce titre » désigne. */
  selection: { path: string; label: string } | null;
  /** Sélection multiple dans la page (⌘/Ctrl ou ⇧ + clic) : plusieurs éléments visés par une même demande. */
  selections?: Array<{ path: string; label: string }>;
  /** Applique des opérations vérifiées au formulaire (sans enregistrer) ; renvoie le nombre appliqué. */
  apply: (operations: Operation[]) => number;
};

type Registry = { document: AssistantDocument | null; setDocument: (doc: AssistantDocument | null) => void };

const Context = React.createContext<Registry | null>(null);

export function AssistantProvider({ children }: { children: React.ReactNode }) {
  const [document, setDocument] = React.useState<AssistantDocument | null>(null);
  const value = React.useMemo(() => ({ document, setDocument }), [document]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useAssistantRegistry() {
  return React.useContext(Context);
}

/** Inscrit le document ouvert auprès de la fenêtre Claude, le temps que l'éditeur est affiché. */
export function useAssistantDocument(doc: AssistantDocument | null) {
  const registry = React.useContext(Context);
  const setDocument = registry?.setDocument;
  React.useEffect(() => {
    if (!setDocument) return;
    setDocument(doc);
    return () => setDocument(null);
  }, [setDocument, doc]);
}

export function openAssistant() {
  window.dispatchEvent(new CustomEvent("triaina:assistant"));
}
