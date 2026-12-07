"use client";

import { AlertCircle, ArrowRight, Undo2 } from "lucide-react";
import type { Field } from "@/lib/config/schema";
import { pathLabel } from "@/lib/assistant/proposals";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { t, tn } from "@/lib/i18n";

export const splitKey = (key: string) => key.split(".").map((part) => (/^\d+$/.test(part) ? Number(part) : part));

/**
 * Liste des champs à corriger quand l'enregistrement est refusé (retour d'utilisation : « on ne le voit pas
 * instinctivement »). Chaque ligne mène au champ ; une erreur dans une saison peut aussi être réglée en
 * reprenant le contenu hérité (le champ de la saison est retiré).
 */
export function ErrorListDialog({
  open,
  onOpenChange,
  errors,
  fields,
  seasonIds,
  readOnly,
  onGo,
  onRevert,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  errors: Record<string, string>;
  fields: Field[];
  seasonIds?: string[];
  readOnly: boolean;
  onGo: (key: string) => void;
  onRevert: (key: string) => void;
}) {
  const entries = Object.entries(errors);
  return (
    <Dialog open={open && entries.length > 0} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" data-error-list>
        <DialogHeader>
          <DialogTitle>{tn("editor.errorList.title", entries.length)}</DialogTitle>
          <DialogDescription>{t("editor.errorList.description")}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <ul className="flex flex-col gap-2 pb-2">
            {entries.map(([key, message]) => {
              const path = splitKey(key);
              const inSeason = Boolean(seasonIds?.includes(String(path[0])) && path.length > 1);
              return (
                <li key={key} className="rounded-lg border border-border bg-surface p-3">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium break-words">{pathLabel(fields, path)}</p>
                      <p className="mt-0.5 text-sm text-muted break-words">{message}</p>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap justify-end gap-2">
                    {inSeason && !readOnly && (
                      <Button size="sm" variant="ghost" onClick={() => onRevert(key)}>
                        <Undo2 /> {t("editor.errorList.revert")}
                      </Button>
                    )}
                    <Button size="sm" variant="secondary" onClick={() => onGo(key)}>
                      {t("editor.errorList.go")} <ArrowRight />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
