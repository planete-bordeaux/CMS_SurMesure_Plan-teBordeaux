"use client";

import * as React from "react";
import type { Field, SeasonDef, SeasonsConfig } from "@/lib/config/schema";
import type { Path } from "@/lib/content/document";
import type { Values } from "@/lib/content/values";
import { countLeaves, inheritedFrom, isEmptyValue, mergeInherit, type Layer } from "@/lib/seasons/variants";
import { t } from "@/lib/i18n";
import type { LayeringContext } from "./editor-context";
import { adoptInheritedLists, deleteIn, getIn, withKeys } from "./form-state";

/**
 * Édition en couches d'un document : saisons (une à la fois) et repli sur la langue par défaut.
 *
 * L'état de l'éditeur reste UN arbre de valeurs (le fichier lui-même : contenu commun + une clé par saison).
 * Ce hook calcule ce qui s'affiche (`shown` : les couches fusionnées), traduit chaque modification
 * vers la bonne couche et décrit d'où vient chaque valeur héritée.
 */

type Labeled = Layer & { label: string };

export type LayeringInput = {
  /** Champs du schéma étendu (communs + une couche par saison). */
  dataFields: Field[];
  seasons?: SeasonsConfig | null;
  /** Saisons éditables du document ; absent si le contenu n'est pas saisonnier. */
  seasonIds: string[] | undefined;
  /** Valeurs de la langue par défaut (site.locale_fallback) ; undefined : repli inactif. */
  fallback: { locale: string; values: Values } | null | undefined;
  values: Values;
  base: Values;
  setValues: React.Dispatch<React.SetStateAction<Values>>;
  rawOnChange: (path: Path, value: unknown) => void;
  rawErrorFor: (path: Path) => string | undefined;
  rawOnBlur: (path: Path) => void;
  storageKey: string;
  /** Couche ouverte par défaut (sans choix mémorisé) : la saison que l'aperçu de la page affiche. */
  defaultTarget?: string | null;
};

function languageName(locale: string): string {
  try {
    return new Intl.DisplayNames(["fr"], { type: "language" }).of(locale) ?? locale;
  } catch {
    return locale;
  }
}

/** Fusion des couches pour une cible d'édition (voir en-tête de fichier). */
function fold(tree: Values, fallback: Values | null, target: string | null): Values {
  let acc = mergeInherit(fallback ?? {}, tree) as Values;
  if (target) {
    if (fallback && fallback[target]) acc = mergeInherit(acc, fallback[target]) as Values;
    if (tree[target]) acc = mergeInherit(acc, tree[target]) as Values;
  }
  return acc;
}

export function useLayering(input: LayeringInput) {
  const { dataFields, seasons, seasonIds, fallback, values, base, setValues, rawOnChange, rawErrorFor, rawOnBlur, storageKey, defaultTarget } = input;
  const seasonal = Boolean(seasons && seasonIds);
  const fallbackValues = React.useMemo(() => (fallback ? withKeys(fallback.values, dataFields) : null), [fallback, dataFields]);
  const layered = seasonal || Boolean(fallbackValues);
  const fallbackLanguage = fallback ? languageName(fallback.locale) : null;

  // Couche modifiée : « Commun » (null) ou une saison, mémorisée pour la session.
  const initial = defaultTarget && seasonIds?.includes(defaultTarget) ? defaultTarget : null;
  const [target, setTargetState] = React.useState<string | null>(initial);
  React.useEffect(() => {
    try {
      const stored = sessionStorage.getItem(storageKey);
      setTargetState(stored === "" ? null : stored && seasonIds?.includes(stored) ? stored : initial);
    } catch {
      setTargetState(initial);
    }
  }, [storageKey, seasonIds, initial]);
  const setTarget = React.useCallback(
    (next: string | null) => {
      setTargetState(next);
      try {
        // « Commun » est mémorisé par une chaîne vide (sinon la saison par défaut reviendrait).
        sessionStorage.setItem(storageKey, next ?? "");
      } catch {
        // Stockage indisponible : le choix vaut pour cet écran seulement.
      }
    },
    [storageKey],
  );
  const season: SeasonDef | undefined = target ? seasons?.list.find((s) => s.id === target) : undefined;
  const activeTarget = season ? season.id : null;

  const shown = React.useMemo(() => (layered ? fold(values, fallbackValues, activeTarget) : values), [layered, values, fallbackValues, activeTarget]);
  const shownBase = React.useMemo(() => (layered ? fold(base, fallbackValues, activeTarget) : base), [layered, base, fallbackValues, activeTarget]);

  // Couches dont la valeur est héritée, de la plus prioritaire à la moins prioritaire.
  const inheritLayers = React.useMemo<Layer[]>(() => {
    const layers: Layer[] = [];
    const language = fallbackLanguage ?? "";
    const add = (layer: Labeled) => layers.push(layer);
    if (activeTarget && fallbackValues?.[activeTarget]) add({ id: "fallback", data: fallbackValues[activeTarget], label: language });
    if (activeTarget) add({ id: "common", data: values, label: t("seasons.editor.common") });
    if (fallbackValues) add({ id: "fallback", data: fallbackValues, label: language });
    return layers;
  }, [activeTarget, fallbackValues, values, fallbackLanguage]);

  const ownTree = React.useMemo(() => (activeTarget ? (values[activeTarget] as Values | undefined) : values) ?? {}, [activeTarget, values]);
  const prefix = React.useCallback((path: Path): Path => (activeTarget ? [activeTarget, ...path] : path), [activeTarget]);

  // Écrire dans un élément d'une liste héritée : la liste est d'abord recopiée dans la couche (voir adoptInheritedLists).
  const write = React.useCallback(
    (path: Path, value: unknown) => {
      if (layered && path.some((key) => typeof key === "number")) {
        const layer: Path = activeTarget ? [activeTarget] : [];
        setValues((prev) => adoptInheritedLists(prev, layer, path, () => fold(prev, fallbackValues, activeTarget)));
      }
      rawOnChange(prefix(path), value);
    },
    [layered, activeTarget, fallbackValues, setValues, rawOnChange, prefix],
  );
  const onChange = write;
  const errorFor = React.useCallback((path: Path) => rawErrorFor(prefix(path)), [rawErrorFor, prefix]);
  const onBlur = React.useCallback((path: Path) => rawOnBlur(prefix(path)), [rawOnBlur, prefix]);
  const remove = React.useCallback((path: Path) => setValues((prev) => deleteIn(prev, prefix(path), true)), [setValues, prefix]);

  const layering = React.useMemo<LayeringContext | null>(() => {
    if (!layered) return null;
    return {
      kind: activeTarget ? "season" : "common",
      season: season ? { id: season.id, label: season.label, color: season.color } : undefined,
      fallbackLanguage,
      isOwn: (path) => !isEmptyValue(getIn(ownTree, path)),
      source: (path) => {
        const found = inheritedFrom(inheritLayers, path);
        if (!found) return null;
        return { label: (found.layer as Labeled).label, fallback: found.layer.id === "fallback" };
      },
      layerValue: (path) => getIn(ownTree, path),
      setLayer: write,
      revert: (path, empty) => (activeTarget ? remove(path) : rawOnChange(path, empty ?? "")),
      personalize: (path, items) => rawOnChange(prefix(path), structuredClone(items)),
    };
  }, [layered, activeTarget, season, fallbackLanguage, ownTree, inheritLayers, rawOnChange, prefix, remove, write]);

  const counts = React.useMemo(() => Object.fromEntries((seasonIds ?? []).map((id) => [id, countLeaves(values[id])])), [seasonIds, values]);

  return { seasonal, layered, target: activeTarget, setTarget, season, shown, shownBase, onChange, onBlur, errorFor, layering, counts, fallbackLanguage };
}
