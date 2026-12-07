"use client";

import * as React from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DeleteSiteDialog } from "./delete-site-dialog";

/** Réglages d'un site : le retirer du CMS (le dépôt Git n'est pas touché). */
export function DeleteSiteCard({ siteSlug, siteName }: { siteSlug: string; siteName: string }) {
  const [open, setOpen] = React.useState(false);
  return (
    <Card className="border-[color-mix(in_oklab,var(--danger)_25%,var(--border))]">
      <CardHeader>
        <CardTitle>Supprimer le site du CMS</CardTitle>
        <CardDescription>Le site disparaît du CMS pour tout le monde. Le dépôt Git, le contenu et son historique ne sont pas touchés.</CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="destructive-ghost" onClick={() => setOpen(true)}>
          <Trash2 /> Supprimer {siteName}
        </Button>
        <DeleteSiteDialog siteSlug={siteSlug} siteName={siteName} open={open} onOpenChange={setOpen} />
      </CardContent>
    </Card>
  );
}
