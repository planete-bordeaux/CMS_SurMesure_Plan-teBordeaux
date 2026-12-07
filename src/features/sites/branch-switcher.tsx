"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { changeBranchAction, siteBranchesAction } from "@/server/actions/settings";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** Réglages : changer la branche suivie par le CMS (lecture et enregistrements). Réservé à l'agence. */
export function BranchSwitcher({ siteSlug, current }: { siteSlug: string; current: string }) {
  const router = useRouter();
  const [branches, setBranches] = React.useState<string[] | null>(null);
  const [value, setValue] = React.useState(current);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    void siteBranchesAction(siteSlug).then((result) => {
      if (!cancelled && result.ok) setBranches(result.data.branches);
    });
    return () => {
      cancelled = true;
    };
  }, [siteSlug]);

  if (!branches || branches.length === 0) return null;

  const change = async () => {
    setBusy(true);
    const result = await changeBranchAction(siteSlug, value);
    setBusy(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success(`Le CMS suit maintenant la branche « ${value} »`);
    router.refresh();
  };

  return (
    <div className="mt-5 flex flex-wrap items-end gap-3 border-t border-border pt-4">
      <div className="space-y-1.5">
        <label htmlFor="branch-select" className="text-xs text-muted">
          Changer la branche suivie
        </label>
        <Select value={value} onValueChange={setValue}>
          <SelectTrigger id="branch-select" className="w-64 font-mono text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {branches.map((branch) => (
              <SelectItem key={branch} value={branch} className="font-mono text-xs">
                {branch}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Button variant="secondary" size="sm" onClick={change} loading={busy} disabled={value === current}>
        Suivre cette branche
      </Button>
      <p className="basis-full text-xs text-muted">Les enregistrements du CMS iront sur cette branche, et c&apos;est elle que le CMS lit. Utile pour tester une branche avant de la fusionner.</p>
    </div>
  );
}
