import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DesignShowcase } from "@/features/design/design-showcase";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: t("design.title") };

export default async function DesignPage() {
  // En production, la vitrine n'est ouverte que si on l'active explicitement.
  if (process.env.NODE_ENV === "production" && process.env.ENABLE_DESIGN_PAGE !== "true") notFound();
  return <DesignShowcase />;
}
