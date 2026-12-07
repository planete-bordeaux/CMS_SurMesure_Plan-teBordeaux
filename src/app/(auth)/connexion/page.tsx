import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CoBrandLockup } from "@/components/app/logo";
import { LoginForm } from "@/features/auth/login-form";
import { PasswordLoginForm } from "@/features/auth/password-login-form";
import { env } from "@/lib/env";
import { DemoAccess } from "@/features/auth/demo-access";
import { listDemoAccounts } from "@/lib/auth/demo";
import { getActor } from "@/server/session";

export const metadata: Metadata = { title: "Connexion" };

const ERRORS: Record<string, string> = {
  lien: "Ce lien a expiré ou a déjà été utilisé. Demandez-en un nouveau.",
  demo: "Ce compte de démonstration est introuvable dans la base locale : lancez « pnpm setup ».",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  if (await getActor()) redirect(params.suite?.startsWith("/") && !params.suite.startsWith("//") ? params.suite : "/");
  const error = params.erreur ? (ERRORS[params.erreur] ?? ERRORS.lien) : undefined;
  const password = env.authMode === "password";
  const demoAccounts = password ? [] : await listDemoAccounts();

  return (
    <>
      <CoBrandLockup />
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-16">
        <h1 className="font-display text-5xl leading-[1.05]">{password ? "Connexion" : "Bon retour"}</h1>
        <p className="mt-3 mb-8 text-md text-muted">
          {password ? "Bienvenue dans l’espace de gestion du site Planète Bordeaux. Entrez votre adresse e-mail et votre mot de passe." : "Entrez votre adresse e-mail : nous vous envoyons un lien pour vous connecter, sans mot de passe."}
        </p>
        {password ? <PasswordLoginForm next={params.suite} /> : <LoginForm next={params.suite} error={error} />}
        {!password && <DemoAccess accounts={demoAccounts} next={params.suite} />}
        {!password && (
          <p className="mt-8 text-xs leading-relaxed text-subtle">Pas encore d&apos;accès ? Demandez à votre contact chez Triaina de vous inviter.</p>
        )}
      </div>
      <p className="text-xs text-subtle">
        Planète Bordeaux × Triaina · Accès réservé à l&apos;équipe de Planète Bordeaux et à l&apos;agence Triaina
      </p>
    </>
  );
}
