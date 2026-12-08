"use client";

import * as React from "react";
import type { Path } from "@/lib/content/document";
import type { SiteConfig } from "@/lib/config/schema";

export type MediaPickerRequest = { kind: "image" | "file"; accept?: string[]; current?: string | null };

/**
 * Édition en couches : contenu saisonnier (une saison à la fois) et/ou langue avec repli sur la langue
 * par défaut. Les chemins sont ceux du schéma commun ; le contexte les traduit vers la bonne couche.
 * Absent (null) pour un contenu qui n'en a pas : l'éditeur se comporte alors exactement comme avant.
 */
export type LayeringContext = {
  kind: "common" | "season";
  season?: { id: string; label: string; color: string };
  /** Nom de la langue de repli (« français »), si le repli est actif. */
  fallbackLanguage: string | null;
  /** Ce champ a-t-il une valeur dans la couche modifiée ? */
  isOwn: (path: Path) => boolean;
  /** D'où vient la valeur affichée quand la couche n'en a pas ? */
  source: (path: Path) => { label: string; fallback: boolean } | null;
  /** Valeur de la couche modifiée (chemin du schéma commun). */
  layerValue: (path: Path) => unknown;
  setLayer: (path: Path, value: unknown) => void;
  /** Retour à la valeur héritée : supprime la clé (saison) ou vide le champ (langue). */
  revert: (path: Path, empty?: unknown) => void;
  /** Copie la liste héritée dans la couche pour la personnaliser. */
  personalize: (path: Path, items: unknown) => void;
};

export type EditorContextValue = {
  siteSlug: string;
  media: SiteConfig["media"];
  readOnly: boolean;
  dir: "ltr" | "rtl";
  locale?: string;
  onChange: (path: Path, value: unknown) => void;
  onBlur: (path: Path) => void;
  errorFor: (path: Path) => string | undefined;
  pickMedia: (request: MediaPickerRequest) => Promise<string | null>;
  /** Adresse du site (prévisualisation si elle existe) : ouvrir un fichier lié hors médiathèque (/pro/wp-content/…pdf). */
  siteUrl?: string | null;
  layering?: LayeringContext | null;
};

const Context = React.createContext<EditorContextValue | null>(null);

export function EditorProvider({ value, children }: { value: EditorContextValue; children: React.ReactNode }) {
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useEditor() {
  const value = React.useContext(Context);
  if (!value) throw new Error("useEditor doit être utilisé dans l'éditeur.");
  return value;
}

/** Identifiant DOM d'un champ à partir de son chemin (« seo.title » → « f-seo-title »). */
export const fieldId = (path: Path) => `f-${path.join("-")}`.replace(/[^\w-]/g, "_");
