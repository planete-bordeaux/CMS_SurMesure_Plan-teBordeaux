import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/server/session";
import { connectionContext } from "@/server/services/connect";
import { TopBar } from "@/features/shell/top-bar";
import { ConnectWizard } from "@/features/sites/connect-wizard";

export const metadata: Metadata = { title: "Connecter un site" };

export default async function NewSitePage({ searchParams }: { searchParams: Promise<{ installation?: string; erreur?: string; github?: string }> }) {
  const actor = await requireActor();
  const context = await connectionContext(actor).catch(() => notFound());
  const params = await searchParams;
  return (
    <>
      <TopBar />
      <main id="contenu" className="mx-auto max-w-3xl px-4 pt-10 pb-20 sm:px-6">
        <h1 className="font-display text-5xl leading-[1.05]">Connecter un site</h1>
        <p className="mt-3 max-w-xl text-md text-muted">
          Le contenu reste dans le dépôt Git du client. Le CMS s&apos;y branche à travers la GitHub App : chaque enregistrement devient un commit, et
          l&apos;hébergeur republie le site automatiquement.
        </p>
        <ConnectWizard
          context={context}
          initialInstallation={params.installation ? Number(params.installation) : undefined}
          error={params.erreur}
          created={params.github === "creee"}
        />
      </main>
    </>
  );
}
