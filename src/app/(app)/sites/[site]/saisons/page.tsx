import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireActor } from "@/server/session";
import { getSeasonsView } from "@/server/services/seasons";
import { SeasonsScreen } from "@/features/seasons/seasons-screen";

export const metadata: Metadata = { title: "Saisons" };

/** Écran Saisons : n'existe que si le site déclare le bloc « seasons » (sinon : introuvable). */
export default async function SeasonsPage({ params }: { params: Promise<{ site: string }> }) {
  const actor = await requireActor();
  const { site } = await params;
  const view = await getSeasonsView(actor, site).catch(() => notFound());
  return <SeasonsScreen view={view} />;
}
