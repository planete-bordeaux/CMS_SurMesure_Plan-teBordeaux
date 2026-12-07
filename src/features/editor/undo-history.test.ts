import { describe, expect, it } from "vitest";
import { initialUndo, MERGE_MS, recordChange, redoStep, undoStep } from "./undo-history";

const v = (titre: string) => ({ titre });

describe("historique ⌘Z de l'éditeur", () => {
  it("revient une étape à la fois, puis rétablit", () => {
    let state = initialUndo(v("A"));
    state = recordChange(state, v("B"), 1_000);
    state = recordChange(state, v("C"), 1_000 + MERGE_MS * 2);
    const first = undoStep(state)!;
    expect(first.values).toEqual(v("B"));
    const second = undoStep(first.state)!;
    expect(second.values).toEqual(v("A"));
    expect(undoStep(second.state)).toBeNull();
    const again = redoStep(second.state)!;
    expect(again.values).toEqual(v("B"));
    expect(redoStep(again.state)!.values).toEqual(v("C"));
  });

  it("une frappe continue ne fait qu'une étape ; une nouvelle modification efface ce qui pouvait être rétabli", () => {
    let state = initialUndo(v(""));
    for (const [i, text] of ["B", "Bo", "Bon", "Bonj"].entries()) state = recordChange(state, v(text), 1_000 + i * 100);
    expect(state.past).toHaveLength(1);
    const undone = undoStep(state)!;
    expect(undone.values).toEqual(v(""));
    const changed = recordChange(undone.state, v("Salut"), 5_000);
    expect(changed.future).toHaveLength(0);
  });

  it("élément de la page dupliqué, déplacé ou supprimé : l'étape rejoue l'opération inverse, puis l'opération", () => {
    let state = initialUndo(v("A"));
    const op = { op: "remove" as const, item: "photos.1" };
    const undo = { op: "restore" as const, item: "photos.1" };
    state = recordChange(state, v("A sans photo"), 1_000, { structure: { op, undo } });
    // Une saisie juste après ne se fond pas dans l'étape de structure.
    state = recordChange(state, v("A sans photo !"), 1_050);
    expect(state.past).toHaveLength(2);
    const text = undoStep(state)!;
    expect(text.structure).toBeUndefined();
    const structure = undoStep(text.state)!;
    expect(structure.values).toEqual(v("A"));
    expect(structure.structure).toEqual(undo);
    expect(redoStep(structure.state)!.structure).toEqual(op);
  });
});
