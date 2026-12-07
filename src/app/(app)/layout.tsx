import { requireActor } from "@/server/session";
import { agencyOrganizations, listAccessibleSites } from "@/server/access";
import { AppContextProvider } from "@/features/shell/app-context";
import { CommandPalette } from "@/features/shell/command-palette";

/** Application connectée : la session est vérifiée ici ET dans chaque page / action. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireActor();
  const [sites, orgs] = await Promise.all([listAccessibleSites(actor), agencyOrganizations(actor)]);
  return (
    <AppContextProvider
      value={{
        actor,
        isAgency: orgs.length > 0,
        sites: sites.map(({ site, role }) => ({
          slug: site.slug,
          name: site.name,
          url: site.url,
          logoUrl: site.logoUrl,
          accentColor: site.accentColor,
          role,
        })),
      }}
    >
      <a
        href="#contenu"
        className="sr-only z-[100] rounded-md bg-surface px-3 py-2 shadow-md focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Aller au contenu
      </a>
      {children}
      <CommandPalette />
    </AppContextProvider>
  );
}
