"use client";

import * as React from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { ArrowLeft, ExternalLink, FlaskConical } from "lucide-react";
import { Illustration } from "@/components/app/illustrations";
import { Button } from "@/components/ui/button";
import { EMAIL_STORAGE_KEY } from "./login-form";

/** Masque une adresse : « claire.martin@hotel.fr » → « cl•••••••@hotel.fr ». */
function maskEmail(email: string) {
  const [local, domain] = email.split("@");
  if (!local || !domain) return email;
  return `${local.slice(0, 2)}${"•".repeat(Math.max(3, local.length - 2))}@${domain}`;
}

export function CheckInbox({ devMailbox }: { devMailbox: boolean }) {
  const [email, setEmail] = React.useState<string | null>(null);
  const [devLink, setDevLink] = React.useState<string | null>(null);

  React.useEffect(() => {
    try {
      setEmail(sessionStorage.getItem(EMAIL_STORAGE_KEY));
    } catch {}
  }, []);

  // Développement : récupère le lien depuis la boîte locale (aucun e-mail réel).
  React.useEffect(() => {
    if (!devMailbox || !email) return;
    let cancelled = false;
    const load = async () => {
      const response = await fetch(`/api/dev/mailbox?to=${encodeURIComponent(email)}`, { cache: "no-store" });
      if (!response.ok || cancelled) return;
      const [latest] = (await response.json()) as Array<{ link?: string; at: string }>;
      if (latest?.link && Date.now() - new Date(latest.at).getTime() < 15 * 60 * 1000) setDevLink(latest.link);
      else if (!cancelled) setTimeout(load, 1500);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [devMailbox, email]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
      className="flex flex-col items-start"
    >
      <Illustration name="inbox" className="-ml-4 [&_svg]:w-36" />
      <h1 className="mt-4 font-display text-5xl leading-[1.05]">Vérifiez votre boîte mail</h1>
      <p className="mt-3 text-md text-muted">
        {email ? (
          <>
            Si un compte existe pour <strong className="font-medium text-foreground">{maskEmail(email)}</strong>, un lien de
            connexion vient d&apos;être envoyé.
          </>
        ) : (
          "Si un compte existe pour cette adresse, un lien de connexion vient d'être envoyé."
        )}{" "}
        Il est valable 15 minutes.
      </p>
      <ul className="mt-6 space-y-2 text-sm text-muted">
        <li>• Pensez à regarder dans les courriers indésirables.</li>
        <li>• Vous pouvez fermer cet onglet : le lien ouvre une nouvelle session.</li>
      </ul>

      {devMailbox && (
        <div className="mt-8 w-full rounded-xl border border-dashed border-border-strong bg-surface p-4">
          <p className="flex items-center gap-2 text-xs font-medium tracking-wide text-subtle uppercase">
            <FlaskConical className="size-3.5" /> Mode développement
          </p>
          {devLink ? (
            <Button asChild variant="soft" className="mt-3">
              <a href={devLink}>
                Ouvrir le lien de connexion <ExternalLink />
              </a>
            </Button>
          ) : (
            <p className="mt-2 text-sm text-muted">Le lien s&apos;affiche aussi dans la console du serveur.</p>
          )}
        </div>
      )}

      <Button asChild variant="ghost" className="mt-8 -ml-3">
        <Link href="/connexion">
          <ArrowLeft /> Utiliser une autre adresse
        </Link>
      </Button>
    </motion.div>
  );
}
