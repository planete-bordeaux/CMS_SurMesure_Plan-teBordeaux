import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CoBrandLockup } from "@/components/app/logo";
import { CheckInbox } from "@/features/auth/check-inbox";
import { env } from "@/lib/env";

export const metadata: Metadata = { title: "Vérifiez votre boîte mail" };

export default function VerifyPage() {
  // Mode verrouillé : pas de lien par e-mail.
  if (env.authMode === "password") redirect("/connexion");
  return (
    <>
      <CoBrandLockup />
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-16">
        <CheckInbox devMailbox={env.devMailbox} />
      </div>
      <p className="text-xs text-subtle">© Planète Bordeaux × Triaina</p>
    </>
  );
}
