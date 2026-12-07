"use client";

import * as React from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, Check, Redo2, RotateCcw, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Spinner } from "@/components/ui/spinner";
import { StatusBadge, type DeployState } from "./status-badge";
import { cn } from "@/lib/utils";
import { t, tn } from "@/lib/i18n";

export type SaveState = "clean" | "dirty" | "saving" | "saved" | "error";

/**
 * Barre d'enregistrement collante : état (modifié / enregistrement / publié),
 * nombre de modifications, statut de publication et actions.
 */
export function SaveBar({
  state,
  changes = 0,
  deployState,
  deployUrl,
  onSave,
  onDiscard,
  onShowErrors,
  onUndo,
  onRedo,
  readOnly = false,
  className,
}: {
  state: SaveState;
  changes?: number;
  deployState?: DeployState;
  deployUrl?: string | null;
  onSave?: () => void;
  onDiscard?: () => void;
  /** Ouvre la liste des champs à corriger (état « erreur »). */
  onShowErrors?: () => void;
  /** Annuler / rétablir la dernière modification (⌘Z / ⇧⌘Z) ; absent : rien à annuler ou à rétablir. */
  onUndo?: () => void;
  onRedo?: () => void;
  readOnly?: boolean;
  className?: string;
}) {
  const dirty = state === "dirty" || state === "error";
  return (
    <div
      className={cn(
        "@container flex items-center gap-3 border-t border-border bg-[color-mix(in_oklab,var(--surface)_88%,transparent)] px-4 py-2.5 backdrop-blur-md safe-bottom",
        "sm:rounded-xl sm:border sm:shadow-md",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2 text-sm" aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={state}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
            className="flex min-w-0 items-center gap-2"
          >
            {state === "clean" && (
              <>
                <Check className="size-4 text-success" />
                <span className="truncate text-muted">{t("save.clean")}</span>
              </>
            )}
            {state === "dirty" && (
              <>
                <span className="size-2 shrink-0 rounded-full bg-warning" />
                <span className="truncate font-medium">{tn("save.changes", changes)}</span>
                <span className="truncate text-muted @max-xl:hidden">· {t("save.dirty")}</span>
              </>
            )}
            {state === "saving" && (
              <>
                <Spinner className="text-muted" />
                <span className="truncate text-muted">{t("save.saving")}</span>
              </>
            )}
            {state === "saved" && (
              <>
                <Check className="size-4 text-success" />
                <span className="truncate font-medium">{t("save.saved")}</span>
              </>
            )}
            {state === "error" && (
              <>
                <AlertCircle className="size-4 text-danger" />
                <span className="truncate font-medium text-danger">{t("save.error")}</span>
                {onShowErrors && (
                  <button type="button" onClick={onShowErrors} className="shrink-0 rounded px-1 text-sm font-medium text-danger underline underline-offset-2 focus-ring" data-show-errors>
                    {t("editor.errorList.show")}
                  </button>
                )}
              </>
            )}
          </motion.span>
        </AnimatePresence>
        {deployState && !dirty && state !== "saving" && (
          <StatusBadge state={deployState} url={deployUrl} className="ml-1 @max-lg:hidden" />
        )}
      </div>
      {!readOnly && (
        <div className="flex shrink-0 items-center gap-2">
          {(onUndo || onRedo) && (
            <div className="flex items-center" data-history>
              <Button variant="ghost" size="icon" aria-label={t("editor.history.undo")} title={t("editor.history.undo")} disabled={!onUndo} onClick={onUndo} className="max-sm:size-10">
                <Undo2 />
              </Button>
              <Button variant="ghost" size="icon" aria-label={t("editor.history.redo")} title={t("editor.history.redo")} disabled={!onRedo} onClick={onRedo} className="max-sm:size-10 @max-md:hidden">
                <Redo2 />
              </Button>
            </div>
          )}
          {dirty && onDiscard && (
            <Button variant="ghost" size="md" onClick={onDiscard} className="@max-lg:w-8 @max-lg:px-0 max-sm:size-10">
              <RotateCcw />
              <span className="@max-lg:sr-only">{t("save.discard")}</span>
            </Button>
          )}
          <Button
            variant="primary"
            size="md"
            onClick={onSave}
            disabled={!dirty}
            loading={state === "saving"}
            className="max-sm:h-10 max-sm:px-4"
          >
            {t("common.save")}
            <Kbd className="ml-1 border-white/20 bg-white/10 text-current shadow-none @max-md:hidden">⌘S</Kbd>
          </Button>
        </div>
      )}
    </div>
  );
}
