import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GitBranch, HardDrive } from "lucide-react";
import { GithubIcon } from "@/components/app/github-icon";
import { requireActor } from "@/server/session";
import { siteSettings } from "@/server/services/settings";
import { PageHeader } from "@/components/app/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SiteSettingsForm } from "@/features/sites/site-settings-form";
import { siteAddresses } from "@/lib/config/addresses";
import { ConfigEditor } from "@/features/sites/config-editor";
import { BranchSwitcher } from "@/features/sites/branch-switcher";
import { DeleteSiteCard } from "@/features/sites/delete-site-card";
import { AssistantModelPicker } from "@/features/sites/assistant-model-card";
import { env } from "@/lib/env";

export const metadata: Metadata = { title: "Réglages" };

export default async function SettingsPage({ params }: { params: Promise<{ site: string }> }) {
  const actor = await requireActor();
  const { site: slug } = await params;
  const data = await siteSettings(actor, slug).catch(() => notFound());
  const { site, config } = data;
  const media = config.result?.ok ? config.result.config.media : undefined;
  // Adresses effectives (configuration du dépôt, sauf adresse saisie dans le CMS) et celles de la configuration.
  const addresses = siteAddresses(config.result?.ok ? config.result.config : null, site);

  return (
    <div className="mx-auto max-w-4xl pb-16">
      <PageHeader crumbs={[{ label: site.name, href: `/sites/${slug}` }, { label: "Réglages" }]} title="Réglages du site" />
      <div className="space-y-6 px-4 sm:px-8">
        <Card>
          <CardHeader>
            <CardTitle>Identité et marque blanche</CardTitle>
            <CardDescription>Ce que voient les clients : nom, logo et couleur de leur espace.</CardDescription>
          </CardHeader>
          <CardContent>
            <SiteSettingsForm site={{ ...site, url: addresses.url, previewUrl: addresses.previewUrl }} configured={addresses.configured} media={media} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Claude</CardTitle>
            <CardDescription>Modèle utilisé par la fenêtre « Demander à Claude » pour ce site.</CardDescription>
          </CardHeader>
          <CardContent>
            <AssistantModelPicker siteSlug={slug} current={site.assistantModel ?? null} fallback={env.assistant.model} configured={Boolean(env.assistant.apiKey)} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Dépôt</CardTitle>
            <CardDescription>Le contenu du site vit dans ce dépôt Git. Chaque enregistrement y crée un commit.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-4 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs text-muted">Source</dt>
                <dd className="mt-1 flex items-center gap-1.5 font-medium">
                  {site.storeKind === "github" ? <GithubIcon className="size-4" /> : <HardDrive className="size-4" />}
                  {site.storeKind === "github" ? "GitHub" : "Dépôt local (démo)"}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs text-muted">Dépôt</dt>
                <dd className="mt-1 truncate font-mono text-xs">
                  {site.storeKind === "github" ? (
                    <a className="underline underline-offset-4" href={`https://github.com/${site.repoOwner}/${site.repoName}`} target="_blank" rel="noreferrer">
                      {site.repoOwner}/{site.repoName}
                    </a>
                  ) : (
                    site.localPath
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Branche</dt>
                <dd className="mt-1 flex items-center gap-1.5 font-mono text-xs">
                  <GitBranch className="size-3.5" /> {site.branch}
                </dd>
              </div>
            </dl>
            {site.storeKind === "github" && data.canArchive && <BranchSwitcher siteSlug={slug} current={site.branch} />}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Configuration du contenu</CardTitle>
            <CardDescription>
              Le fichier <code className="font-mono text-xs">triaina.config.yml</code> décrit ce que le client peut modifier. Les écrans du CMS sont générés à partir de lui.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ConfigEditor siteSlug={slug} initial={config.text} sha={config.sha} readOnly={!data.canWriteConfig} />
          </CardContent>
        </Card>

        {data.canArchive && <DeleteSiteCard siteSlug={slug} siteName={site.name} />}
      </div>
    </div>
  );
}
