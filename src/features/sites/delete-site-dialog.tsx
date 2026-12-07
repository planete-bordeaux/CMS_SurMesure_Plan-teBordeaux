"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { deleteSiteAction } from "@/server/actions/settings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/**
 * Suppression d'un site du CMS : irréversible côté CMS (connexion, membres, journal), mais le dépôt Git
 * n'est pas touché. On doit retaper le nom du site.
 */
export function DeleteSiteDialog({
  siteSlug,
  siteName,
  open,
  onOpenChange,
  redirectTo = "/",
}: {
  siteSlug: string;
  siteName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  redirectTo?: string | null;
}) {
  const router = useRouter();
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const matches = text.normalize("NFC").trim().toLowerCase() === siteName.normalize("NFC").trim().toLowerCase();

  React.useEffect(() => {
    if (!open) setText("");
  }, [open]);

  const confirm = async () => {
    setBusy(true);
    const result = await deleteSiteAction(siteSlug, text);
    setBusy(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    onOpenChange(false);
    toast.success(`${siteName} a été retiré du CMS`, { description: "Le dépôt Git du site n'a pas été modifié." });
    if (redirectTo) router.push(redirectTo);
    router.refresh();
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogTitle>Supprimer {siteName} du CMS ?</AlertDialogTitle>
        <AlertDialogDescription asChild>
          <div className="space-y-3 text-sm">
            <p>
              Le site disparaît de l&apos;accueil, ses membres perdent l&apos;accès et son journal d&apos;activité est effacé. <strong>Le dépôt Git, le contenu et l&apos;historique du site ne sont pas touchés</strong> : vous
              pourrez le reconnecter plus tard.
            </p>
            <label className="block space-y-1.5">
              <span className="text-foreground">
                Pour confirmer, tapez <strong>{siteName}</strong>
              </span>
              <Input value={text} onChange={(event) => setText(event.target.value)} autoComplete="off" spellCheck={false} aria-label="Nom du site à confirmer" />
            </label>
          </div>
        </AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel>Annuler</AlertDialogCancel>
          <Button variant="destructive" disabled={!matches || busy} loading={busy} onClick={confirm}>
            Supprimer du CMS
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
