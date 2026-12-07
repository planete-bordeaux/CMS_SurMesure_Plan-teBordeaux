"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { restoreVersionAction } from "@/server/actions/history";

/** « Restaurer cette version » : crée un nouveau commit avec le contenu de l'époque. */
export function RestoreButton({
  siteSlug,
  sha,
  path,
  label,
  date,
  undo = false,
}: {
  siteSlug: string;
  sha: string;
  path: string;
  label: string;
  date: string;
  /** Revenir à la version d'avant cette modification. */
  undo?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button size="sm" variant={undo ? "ghost" : "secondary"}>
          <RotateCcw /> {undo ? "Revenir à la version précédente" : "Restaurer cette version"}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogTitle>Restaurer « {label} » ?</AlertDialogTitle>
        <AlertDialogDescription>
          Le contenu redeviendra celui du {date}. Rien n&apos;est effacé : cette restauration est enregistrée comme une nouvelle
          modification, que vous pourrez annuler à son tour.
        </AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel>Annuler</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await restoreVersionAction(siteSlug, { sha, path });
                if (!result.ok) {
                  toast.error(result.error);
                  return;
                }
                toast.success("Version restaurée", { description: "La publication est en cours." });
                router.push(result.data.href);
              })
            }
          >
            Restaurer
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
