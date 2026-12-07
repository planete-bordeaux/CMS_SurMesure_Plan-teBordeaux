"use client";

import * as React from "react";
import { GitMerge } from "lucide-react";
import type { Field } from "@/lib/config/schema";
import type { Values } from "@/lib/content/values";
import { displayValue } from "@/lib/content/diff";
import { mergeThreeWay, resolveConflict, type Conflict } from "@/lib/content/merge3";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { t, tn } from "@/lib/i18n";

export type ConflictState = { base: Values; mine: Values; theirs: Values; theirsSha: string | null; author?: string };

function ValueBox({ field, value, selected, onSelect, label }: { field: Field; value: unknown; selected: boolean; onSelect: () => void; label: string }) {
  const text = displayValue(field, value);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      data-focus-ring
      className={cn(
        "flex min-w-0 flex-1 flex-col gap-1 rounded-lg border p-3 text-left transition-colors focus-ring",
        selected ? "border-accent bg-accent-soft" : "border-border bg-surface hover:border-border-strong",
      )}
    >
      <span className={cn("text-xs font-medium", selected ? "text-accent-text" : "text-muted")}>{label}</span>
      <span className={cn("line-clamp-4 text-sm break-words", !text && "text-subtle italic")}>{text || t("conflict.empty")}</span>
    </button>
  );
}

/**
 * Résolution d'un conflit d'enregistrement : garder ma version, garder la leur,
 * ou choisir champ par champ. Les modifications qui ne se chevauchent pas sont fusionnées d'office.
 */
export function ConflictDialog({
  state,
  fields,
  onClose,
  onResolve,
}: {
  state: ConflictState | null;
  fields: Field[];
  onClose: () => void;
  onResolve: (mode: "mine" | "theirs" | "merged", values: Values) => void;
}) {
  const merge = React.useMemo(() => (state ? mergeThreeWay(state.base, state.mine, state.theirs, fields) : null), [state, fields]);
  const [choices, setChoices] = React.useState<Record<string, "mine" | "theirs">>({});
  const [mode, setMode] = React.useState<"fields" | null>(null);

  React.useEffect(() => {
    setChoices({});
    setMode(null);
  }, [state]);

  if (!state || !merge) return null;
  const key = (c: Conflict) => c.path.join(".");
  const noConflict = merge.conflicts.length === 0;

  const applyChoices = () => {
    let values = merge.merged;
    for (const conflict of merge.conflicts) values = resolveConflict(values, conflict, choices[key(conflict)] ?? "mine");
    onResolve("merged", values);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <span className="mb-1 grid size-9 place-items-center rounded-full bg-warning-soft text-warning">
            <GitMerge className="size-4" />
          </span>
          <DialogTitle>{t("conflict.title")}</DialogTitle>
          <DialogDescription>{t("conflict.description", { who: state.author ?? t("conflict.someone") })}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4 pb-4">
          {merge.autoMerged > 0 && <p className="rounded-lg bg-success-soft px-3 py-2 text-sm text-success">{tn("conflict.autoMerged", merge.autoMerged)}</p>}
          {noConflict ? (
            <p className="text-sm text-muted">Vos modifications ne touchent pas les mêmes champs : elles peuvent être fusionnées sans rien perdre.</p>
          ) : mode === "fields" ? (
            <ul className="space-y-4">
              {merge.conflicts.map((conflict) => (
                <li key={key(conflict)} className="space-y-2">
                  <p className="text-sm font-medium">{conflict.labels.join(" › ")}</p>
                  <div role="radiogroup" aria-label={conflict.labels.join(" › ")} className="flex flex-col gap-2 sm:flex-row">
                    <ValueBox
                      field={conflict.field}
                      value={conflict.mine}
                      label={t("conflict.mine")}
                      selected={(choices[key(conflict)] ?? "mine") === "mine"}
                      onSelect={() => setChoices((c) => ({ ...c, [key(conflict)]: "mine" }))}
                    />
                    <ValueBox
                      field={conflict.field}
                      value={conflict.theirs}
                      label={t("conflict.theirs")}
                      selected={choices[key(conflict)] === "theirs"}
                      onSelect={() => setChoices((c) => ({ ...c, [key(conflict)]: "theirs" }))}
                    />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">
              {tn("save.changes", merge.conflicts.length)} en concurrence : {merge.conflicts.map((c) => c.labels.join(" › ")).join(", ")}.
            </p>
          )}
        </DialogBody>
        <DialogFooter className="sm:justify-between">
          {noConflict ? (
            <>
              <Button onClick={() => onResolve("theirs", state.theirs)}>{t("conflict.keepTheirs")}</Button>
              <Button variant="primary" onClick={() => onResolve("merged", merge.merged)}>
                Enregistrer la fusion
              </Button>
            </>
          ) : mode === "fields" ? (
            <>
              <Button variant="ghost" onClick={() => setMode(null)}>
                {t("common.back")}
              </Button>
              <Button variant="primary" onClick={applyChoices}>
                {t("conflict.apply")}
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={() => setMode("fields")}>
                {t("conflict.fieldByField")}
              </Button>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <Button onClick={() => onResolve("theirs", state.theirs)}>{t("conflict.keepTheirs")}</Button>
                <Button variant="primary" onClick={() => onResolve("mine", state.mine)}>
                  {t("conflict.keepMine")}
                </Button>
              </div>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
