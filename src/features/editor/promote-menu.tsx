"use client";

import * as React from "react";
import Link from "next/link";
import { Check, ChevronDown, Megaphone, Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { promoteDocumentAction } from "@/server/actions/content";
import type { PromotionState } from "@/server/services/content";
import { t } from "@/lib/i18n";

/**
 * Bouton « Mettre en avant » (clé promote de la config) : ajoute la carte du document à une liste d'une autre
 * page (accueil, liste des actualités…) ou l'en retire, en un commit. La carte reprend la version enregistrée :
 * le bouton attend donc que les modifications en cours soient enregistrées.
 */
export function PromoteMenu({
  siteSlug,
  path,
  promotions,
  dirty,
  readOnly,
}: {
  siteSlug: string;
  path: string;
  promotions: PromotionState[];
  dirty: boolean;
  readOnly: boolean;
}) {
  const [present, setPresent] = React.useState(() => new Map(promotions.map((p) => [p.index, p.present])));
  const [busy, setBusy] = React.useState<number | null>(null);
  React.useEffect(() => setPresent(new Map(promotions.map((p) => [p.index, p.present]))), [promotions]);

  if (promotions.length === 0) return null;
  const count = promotions.filter((p) => present.get(p.index)).length;

  const run = async (promotion: PromotionState) => {
    const action = present.get(promotion.index) ? "remove" : "add";
    setBusy(promotion.index);
    const result = await promoteDocumentAction(siteSlug, { path, index: promotion.index, action });
    setBusy(null);
    if (!result.ok) return toast.error(result.error);
    setPresent((map) => new Map(map).set(promotion.index, result.data.present));
    toast.success(t(action === "add" ? "promote.added" : "promote.removed", { target: promotion.label }), {
      action: result.data.targetHref ? { label: t("promote.open"), onClick: () => window.location.assign(result.data.targetHref) } : undefined,
    });
  };

  const trigger = (
    <Button variant="secondary" disabled={readOnly || dirty} className="max-sm:size-10 max-sm:px-0">
      <Megaphone />
      <span className="max-sm:sr-only">{t("promote.button")}</span>
      {count > 0 && <span className="rounded-full bg-accent px-1.5 text-[11px] font-semibold text-accent-foreground tabular-nums max-sm:hidden">{count}</span>}
      <ChevronDown className="max-sm:hidden" />
    </Button>
  );

  if (readOnly || dirty) {
    return (
      <Tooltip content={t(readOnly ? "promote.readOnly" : "promote.saveFirst")}>
        <span className="inline-flex">{trigger}</span>
      </Tooltip>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-64">
        <DropdownMenuLabel>{t("promote.title")}</DropdownMenuLabel>
        {promotions.map((promotion) => {
          const on = present.get(promotion.index);
          return (
            <DropdownMenuItem
              key={promotion.index}
              disabled={busy !== null || Boolean(promotion.problem)}
              onSelect={(event) => {
                event.preventDefault();
                void run(promotion);
              }}
            >
              {on ? <Minus /> : <Plus />}
              <span className="flex-1">{t(on ? "promote.remove" : "promote.add", { target: promotion.label })}</span>
              {on && <Check className="text-accent-text" aria-label={t("promote.present")} />}
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        {promotions
          .filter((p) => p.href)
          .map((promotion) => (
            <DropdownMenuItem key={`open-${promotion.index}`} asChild>
              <Link href={promotion.href}>{t("promote.openTarget", { target: promotion.label })}</Link>
            </DropdownMenuItem>
          ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
