import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { GeistMono } from "geist/font/mono";
import { Manrope, Syne } from "next/font/google";
import { Providers } from "@/components/app/providers";
import { THEME_COOKIE, type ThemePreference } from "@/components/app/theme-switcher";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";
import "@/styles/globals.css";

// Polices : Syne pour les titres (charte Bordeaux · Bordeaux Supérieur, et Triaina), Manrope pour le texte
// (la charte demande une linéale sobre pour les textes longs).
const manrope = Manrope({ subsets: ["latin"], variable: "--font-manrope", display: "swap" });
const syne = Syne({ subsets: ["latin"], weight: ["600", "700", "800"], variable: "--font-syne", display: "swap" });

export const metadata: Metadata = {
  title: { default: t("app.name"), template: `%s · ${t("app.name")}` },
  description: t("app.tagline"),
  applicationName: t("app.name"),
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: t("app.name"), statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#faf8f5" },
    { media: "(prefers-color-scheme: dark)", color: "#150e10" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const stored = (await cookies()).get(THEME_COOKIE)?.value;
  const theme: ThemePreference = stored === "light" || stored === "dark" ? stored : "system";
  return (
    <html
      lang="fr"
      className={cn(theme, manrope.variable, syne.variable, GeistMono.variable)}
      suppressHydrationWarning
    >
      <body className="min-h-dvh">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
