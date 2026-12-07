"use client";

import * as React from "react";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { Button } from "@/components/ui/button";

/** Erreur inattendue : message rassurant, réessayer, revenir à l'accueil. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  React.useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="flex min-h-[70dvh] items-center justify-center px-6">
      <EmptyState
        illustration="content"
        title="Un souci inattendu"
        description="Rien n'a été perdu : vos modifications non enregistrées sont conservées comme brouillon dans ce navigateur."
        action={
          <>
            <Button variant="primary" onClick={reset}>
              Réessayer
            </Button>
            <Button asChild>
              <Link href="/">Mes sites</Link>
            </Button>
          </>
        }
      />
    </main>
  );
}
