import { AuthShowcase } from "@/features/auth/auth-showcase";

/** Écrans de connexion : formulaire à gauche, vitrine du produit à droite (grand écran). */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <main className="flex min-h-dvh flex-col px-6 py-8 sm:px-10">{children}</main>
      <AuthShowcase />
    </div>
  );
}
