"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ImageIcon, X } from "lucide-react";
import { toast } from "sonner";
import type { SiteConfig } from "@/lib/config/schema";
import { accentTokens, normalizeHex } from "@/lib/color";
import { publicToRepo } from "@/lib/media-src";
import { updateSiteSettingsAction } from "@/server/actions/settings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, fieldAria } from "@/components/app/field";
import { ColorInput } from "@/components/app/color-input";
import { t } from "@/lib/i18n";
import { SiteAvatar } from "@/components/app/site-avatar";
import { StatusBadge } from "@/components/app/status-badge";
import { MediaPickerDialog } from "@/features/media/media-picker";

const schema = z.object({
  name: z.string().trim().min(1, "Le nom est obligatoire.").max(80),
  url: z.string().trim().refine((v) => v === "" || /^https?:\/\/\S+$/.test(v), "Adresse invalide (https://…)."),
  previewUrl: z.string().trim().refine((v) => v === "" || /^https?:\/\/\S+$/.test(v), "Adresse invalide (https://…)."),
  accentColor: z.string().refine((v) => v === "" || normalizeHex(v) !== null, "Couleur invalide."),
  logoUrl: z.string(),
});
type Values = z.infer<typeof schema>;

// Couleurs de la charte Bordeaux · Bordeaux Supérieur (rouge, Supérieur rouge, claret, clairet, Supérieur blanc, noir).
const PRESETS = ["#bf1818", "#6d1924", "#b22e36", "#da5b57", "#d5ad07", "#020203"];

export function SiteSettingsForm({
  site,
  configured,
  media,
}: {
  site: { slug: string; name: string; url: string | null; previewUrl: string | null; accentColor: string | null; logoUrl: string | null };
  /** Adresses indiquées par triaina.config.yml (le CMS les suit, sauf adresse saisie ici). */
  configured?: { url: string | null; previewUrl: string | null };
  media: SiteConfig["media"];
}) {
  const router = useRouter();
  const defaults: Values = {
    name: site.name,
    url: site.url ?? "",
    previewUrl: site.previewUrl ?? "",
    accentColor: site.accentColor ?? "#bf1818",
    logoUrl: site.logoUrl ?? "",
  };
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: defaults });
  const [picking, setPicking] = React.useState(false);
  const values = form.watch();
  const tokens = accentTokens(normalizeHex(values.accentColor) ?? "#bf1818");
  const errors = form.formState.errors;

  const submit = form.handleSubmit(async (data) => {
    const result = await updateSiteSettingsAction(site.slug, data);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success("Réglages enregistrés");
    form.reset(data);
    router.refresh();
  });

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <Field id="set-name" label="Nom du site" required error={errors.name?.message}>
        <Input {...fieldAria("set-name", { error: errors.name?.message })} {...form.register("name")} />
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          id="set-url"
          label="Adresse du site"
          description={configured?.url ? t("settings.addressFromConfig", { key: "site.url", value: configured.url }) : "Le domaine public (ex. https://www.hotel.fr)."}
          error={errors.url?.message}
        >
          <Input {...fieldAria("set-url", { error: errors.url?.message, description: true })} placeholder="https://" {...form.register("url")} />
        </Field>
        <Field
          id="set-preview"
          label="Adresse de prévisualisation"
          description={
            configured?.previewUrl
              ? t("settings.addressFromConfig", { key: "site.preview_url", value: configured.previewUrl })
              : "Ex. https://mon-site.pages.dev — utilisée par « Voir le site » et l'aperçu visuel."
          }
          error={errors.previewUrl?.message}
        >
          <Input {...fieldAria("set-preview", { error: errors.previewUrl?.message, description: true })} placeholder="https://" {...form.register("previewUrl")} />
        </Field>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="set-accent" label="Couleur d'accent" description="Boutons et éléments actifs. Le contraste est ajusté automatiquement (AA)." error={errors.accentColor?.message}>
          <div className="space-y-2">
            <ColorInput id="set-accent" value={values.accentColor} onChange={(v) => form.setValue("accentColor", v, { shouldDirty: true })} />
            <div className="flex gap-1.5">
              {PRESETS.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={color}
                  onClick={() => form.setValue("accentColor", color, { shouldDirty: true })}
                  className="size-6 rounded-full ring-1 ring-black/10 transition-transform ring-inset hover:scale-110 focus-ring"
                  data-focus-ring
                  style={{ background: color }}
                />
              ))}
            </div>
          </div>
        </Field>
        <Field id="set-logo" label="Logo" description="Carré de préférence. Choisi dans la médiathèque du site." asGroup>
          <div className="flex items-center gap-3">
            <SiteAvatar site={{ slug: site.slug, name: values.name || site.name, logoUrl: values.logoUrl || null, accentColor: values.accentColor }} size={44} />
            {media && (
              <Button type="button" variant="secondary" size="sm" onClick={() => setPicking(true)}>
                <ImageIcon /> Choisir
              </Button>
            )}
            {values.logoUrl && (
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Retirer le logo" onClick={() => form.setValue("logoUrl", "", { shouldDirty: true })}>
                <X />
              </Button>
            )}
          </div>
        </Field>
      </div>

      <div style={tokens as React.CSSProperties} className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-border-strong p-4">
        <span className="text-xs font-medium text-muted">Aperçu</span>
        <Button type="button" variant="primary" size="sm" tabIndex={-1}>
          Enregistrer
        </Button>
        <Button type="button" variant="soft" size="sm" tabIndex={-1}>
          Nouveau
        </Button>
        <a className="text-sm text-accent-text underline underline-offset-4" tabIndex={-1}>
          Voir le site
        </a>
        <StatusBadge state="success" />
      </div>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" disabled={!form.formState.isDirty} onClick={() => form.reset(defaults)}>
          Annuler
        </Button>
        <Button type="submit" variant="primary" disabled={!form.formState.isDirty} loading={form.formState.isSubmitting}>
          Enregistrer les réglages
        </Button>
      </div>

      <MediaPickerDialog
        siteSlug={site.slug}
        request={picking ? { kind: "image", current: null } : null}
        onClose={(publicPath) => {
          setPicking(false);
          const repo = publicPath ? publicToRepo(media, publicPath) : null;
          if (repo) form.setValue("logoUrl", repo, { shouldDirty: true });
        }}
      />
    </form>
  );
}
