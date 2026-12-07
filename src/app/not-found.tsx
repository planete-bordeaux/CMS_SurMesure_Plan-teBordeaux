import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/app/logo";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col px-6 py-8">
      <Logo />
      <EmptyState
        className="flex-1"
        illustration="search"
        title="Page introuvable"
        description="Cette page n'existe pas, ou vous n'y avez pas accès. Vérifiez l'adresse ou revenez à vos sites."
        action={
          <Button asChild variant="primary">
            <Link href="/">Revenir à mes sites</Link>
          </Button>
        }
      />
    </main>
  );
}
