"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateAssistantModelAction } from "@/server/actions/settings";
import { ASSISTANT_MODELS } from "@/lib/assistant/models";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const DEFAULT = "defaut";

/** Réglages : modèle Claude de la fenêtre « Demander à Claude » pour ce site (agence). */
export function AssistantModelPicker({ siteSlug, current, fallback, configured }: { siteSlug: string; current: string | null; fallback: string; configured: boolean }) {
  const router = useRouter();
  const [value, setValue] = React.useState(current ?? DEFAULT);
  const [busy, setBusy] = React.useState(false);
  const fallbackLabel = ASSISTANT_MODELS.find((m) => m.id === fallback)?.label ?? fallback;
  const chosen = ASSISTANT_MODELS.find((m) => m.id === value);

  const save = async () => {
    setBusy(true);
    const result = await updateAssistantModelAction(siteSlug, value === DEFAULT ? "" : value);
    setBusy(false);
    if (!result.ok) return toast.error(result.error);
    toast.success(`Claude utilise maintenant ${chosen?.label ?? `le modèle par défaut (${fallbackLabel})`} sur ce site`);
    router.refresh();
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <label htmlFor="assistant-model" className="text-xs text-muted">
            Modèle
          </label>
          <Select value={value} onValueChange={setValue}>
            <SelectTrigger id="assistant-model" className="w-72">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={DEFAULT}>Par défaut du CMS ({fallbackLabel})</SelectItem>
              {ASSISTANT_MODELS.map((model) => (
                <SelectItem key={model.id} value={model.id}>
                  {model.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button variant="secondary" size="sm" onClick={save} loading={busy} disabled={value === (current ?? DEFAULT)}>
          Enregistrer
        </Button>
      </div>
      <p className="text-xs text-muted">{chosen?.hint ?? "Le modèle par défaut du CMS s'applique."} Les plafonds de dépense quotidiens restent les mêmes.</p>
      {!configured && <p className="text-xs text-warning">La clé Anthropic n&apos;est pas encore configurée sur ce CMS : la fenêtre Claude n&apos;apparaît pas.</p>}
    </div>
  );
}
