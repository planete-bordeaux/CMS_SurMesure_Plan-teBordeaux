import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CoBrandLockup } from "@/components/app/logo";
import { InvitationForm } from "@/features/auth/invitation-form";
import { readInvitation } from "@/lib/auth/accounts";
import { db } from "@/lib/db/client";
import { env } from "@/lib/env";

export const metadata: Metadata = { title: "Activer votre accès", referrer: "no-referrer", robots: { index: false, follow: false } };

/** Lien d'activation d'un compte invité : la personne choisit son mot de passe (CMS verrouillé uniquement). */
export default async function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  if (env.authMode !== "password") notFound();
  const { token } = await params;
  const person = await readInvitation(db, token);
  return (
    <>
      <CoBrandLockup />
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-16">
        {person ? (
          <>
            <h1 className="font-display text-5xl leading-[1.05]">Bienvenue</h1>
            <p className="mt-3 mb-8 text-md text-muted">Choisissez votre mot de passe pour accéder au CMS. Vous vous connecterez ensuite avec votre adresse e-mail.</p>
            <InvitationForm token={token} email={person.email} name={person.name} />
          </>
        ) : (
          <>
            <h1 className="font-display text-5xl leading-[1.05]">Lien expiré</h1>
            <p className="mt-3 mb-8 text-md text-muted">
              Ce lien a expiré ou a déjà été utilisé. Demandez-en un nouveau à la personne qui vous a invité, ou connectez-vous si votre
              accès est déjà activé.
            </p>
            <Link href="/connexion" className="text-sm font-medium text-accent-text underline-offset-4 hover:underline">
              Aller à la connexion
            </Link>
          </>
        )}
      </div>
      <p className="text-xs text-subtle">© Planète Bordeaux × Triaina</p>
    </>
  );
}
