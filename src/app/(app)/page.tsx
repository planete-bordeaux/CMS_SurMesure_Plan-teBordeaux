import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Plus } from "lucide-react";
import { requireActor } from "@/server/session";
import { homeData } from "@/server/services/sites";
import { SiteCard } from "@/features/agency/site-card";
import { SiteGrid } from "@/features/agency/site-grid";
import { ClientSpaces } from "@/features/agency/client-spaces";
import { listClientSpaces } from "@/server/services/client-spaces";
import { TopBar } from "@/features/shell/top-bar";
import { EmptyState } from "@/components/app/empty-state";
import { LogoMark } from "@/components/app/logo";
import { Button } from "@/components/ui/button";
import { t, tn } from "@/lib/i18n";

export const metadata: Metadata = { title: "Vos sites" };

function greeting(name: string) {
  const hour = Number(new Intl.DateTimeFormat("fr-FR", { hour: "numeric", hour12: false, timeZone: "Europe/Paris" }).format(new Date()));
  const first = name.split(" ")[0] || name;
  return `${hour >= 18 || hour < 5 ? t("greeting.evening") : t("greeting.morning")} ${first}`;
}

export default async function HomePage() {
  const actor = await requireActor();
  const [{ sites, canCreate, isAgency }, spaces] = await Promise.all([homeData(actor), listClientSpaces(actor)]);

  // Un client qui n'a qu'un site arrive directement dessus.
  if (!isAgency && sites.length === 1) redirect(`/sites/${sites[0]!.site.slug}`);

  const today = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" }).format(new Date());

  return (
    <>
      <TopBar />
      <main id="contenu" className="mx-auto max-w-6xl px-4 pt-10 pb-20 sm:px-6 sm:pt-14">
        <section
          data-scheme="dark"
          className="relative mb-10 overflow-hidden rounded-2xl bg-[#1c0d11] bg-[radial-gradient(90%_140%_at_100%_0%,rgb(191_24_24/0.45),transparent_60%)] p-6 text-foreground shadow-md ring-1 ring-white/10 sm:p-9"
        >
          <LogoMark size={320} className="pointer-events-none absolute -right-6 -bottom-12 text-white opacity-[0.12]" />
          <p className="relative font-mono text-[10px] tracking-[0.22em] text-[#f4a0a7] uppercase first-letter:uppercase">{today}</p>
          <h1 className="relative mt-2 font-display text-5xl leading-[1.05] tracking-[-0.02em] sm:text-6xl">{greeting(actor.name || actor.email)}</h1>
          <p className="relative mt-3 text-md text-muted">
            {sites.length ? tn("home.sites", sites.length) : isAgency ? t("home.emptyAgencyTitle") : t("home.emptyClientTitle")}
          </p>
        </section>

        {sites.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border-strong bg-surface">
            <EmptyState
              illustration="sites"
              title={isAgency ? t("home.emptyAgencyTitle") : t("home.emptyClientTitle")}
              description={isAgency ? t("home.emptyAgencyText") : t("home.emptyClientText")}
              action={
                canCreate && (
                  <Button asChild variant="primary">
                    <Link href="/sites/nouveau">
                      <Plus /> {t("home.connect")}
                    </Link>
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <SiteGrid
            items={sites.map(({ site }) => ({ slug: site.slug, name: site.name, url: site.url }))}
            cards={Object.fromEntries(sites.map((access) => [access.site.slug, <SiteCard key={access.site.slug} access={access} />]))}
            toolbar={
              canCreate && (
                <Button asChild variant="primary">
                  <Link href="/sites/nouveau">
                    <Plus /> {t("home.connect")}
                  </Link>
                </Button>
              )
            }
          />
        )}
        {/* Agence (propriétaire) : espaces clients, hors l'espace de l'agence elle-même. */}
        {spaces && <ClientSpaces spaces={spaces.filter((space) => space.admins.length > 0)} />}
      </main>
    </>
  );
}
