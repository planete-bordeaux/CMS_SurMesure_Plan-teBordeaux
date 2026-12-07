import Link from "next/link";
import { Settings } from "lucide-react";
import { EmptyState } from "@/components/app/empty-state";
import { Button } from "@/components/ui/button";
import type { ConfigIssue } from "@/lib/config/parse";
import { ConfigReport } from "./config-report";

/** Écran affiché quand la configuration du site est absente ou invalide. */
export function ConfigErrorScreen({
  message,
  issues,
  agency,
  siteSlug,
}: {
  message: string;
  issues: ConfigIssue[];
  agency: boolean;
  siteSlug: string;
}) {
  if (!agency) {
    return (
      <EmptyState
        className="min-h-[70vh]"
        illustration="content"
        title="Site en cours de maintenance"
        description="L'édition de ce site est momentanément indisponible. Votre agence a été prévenue et revient vers vous très vite."
      />
    );
  }
  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-8">
      <h1 className="font-display text-4xl">Configuration à corriger</h1>
      <p className="mt-2 text-muted">{message} Les clients ne peuvent pas modifier le site tant que ces points ne sont pas corrigés.</p>
      <ConfigReport issues={issues} className="mt-6" />
      <Button asChild variant="primary" className="mt-6">
        <Link href={`/sites/${siteSlug}/reglages`}>
          <Settings /> Ouvrir les réglages
        </Link>
      </Button>
    </div>
  );
}
