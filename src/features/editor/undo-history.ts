import type { Values } from "@/lib/content/values";
import type { StructureOp } from "@/lib/preview/protocol";

/**
 * Historique « ⌘Z » de l'éditeur : chaque étape garde les valeurs d'AVANT la modification (et, pour un élément de
 * la page dupliqué, déplacé ou supprimé, l'opération à rejouer sur l'aperçu dans chaque sens). Une frappe continue
 * dans un même champ ne fait qu'une étape (modifications rapprochées de moins de `MERGE_MS`).
 */

/** Passage d'un état à l'autre sur la page de l'aperçu : `op` (avant → après) et `undo` (après → avant). */
export type StructureStep = { op: StructureOp; undo: StructureOp };

export type UndoEntry = {
  values: Values;
  structure?: StructureStep;
  /** Changement de structure que l'aperçu ne sait pas rejouer pas à pas (ex. proposition de Claude) : recharger la page. */
  reload?: boolean;
};

export type UndoState = { past: UndoEntry[]; future: UndoEntry[]; last: Values; lastAt: number; sealed: boolean };

export const MERGE_MS = 800;
export const MAX_STEPS = 100;

export function initialUndo(values: Values): UndoState {
  return { past: [], future: [], last: values, lastAt: 0, sealed: true };
}

/**
 * Nouvelles valeurs dans l'éditeur. `meta` : l'étape porte une opération de structure (jamais fusionnée).
 * Sans meta, une modification qui suit la précédente de près se fond dans la même étape.
 */
export function recordChange(state: UndoState, values: Values, now: number, meta?: Omit<UndoEntry, "values">): UndoState {
  if (values === state.last) return state;
  const merge = !meta && !state.sealed && now - state.lastAt < MERGE_MS && state.past.length > 0;
  const past = merge ? state.past : [...state.past, { values: state.last, ...meta }].slice(-MAX_STEPS);
  return { past, future: [], last: values, lastAt: now, sealed: Boolean(meta) };
}

/** Revenir d'une étape : valeurs à afficher et opération à rejouer sur l'aperçu. */
export function undoStep(state: UndoState): { state: UndoState; values: Values; structure?: StructureOp; reload?: boolean } | null {
  const entry = state.past[state.past.length - 1];
  if (!entry) return null;
  const redo: UndoEntry = { values: state.last, structure: entry.structure, reload: entry.reload };
  return {
    state: { past: state.past.slice(0, -1), future: [...state.future, redo], last: entry.values, lastAt: 0, sealed: true },
    values: entry.values,
    structure: entry.structure?.undo,
    reload: entry.reload,
  };
}

/** Refaire l'étape annulée. */
export function redoStep(state: UndoState): { state: UndoState; values: Values; structure?: StructureOp; reload?: boolean } | null {
  const entry = state.future[state.future.length - 1];
  if (!entry) return null;
  const back: UndoEntry = { values: state.last, structure: entry.structure, reload: entry.reload };
  return {
    state: { past: [...state.past, back], future: state.future.slice(0, -1), last: entry.values, lastAt: 0, sealed: true },
    values: entry.values,
    structure: entry.structure?.op,
    reload: entry.reload,
  };
}
