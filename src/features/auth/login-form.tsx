"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requestMagicLink, type MagicLinkState } from "@/server/actions/auth";

export const EMAIL_STORAGE_KEY = "triaina:last-email";

export function LoginForm({ next, error }: { next?: string; error?: string }) {
  const router = useRouter();
  const [state, action, pending] = React.useActionState<MagicLinkState, FormData>(requestMagicLink, { ok: false });
  const [email, setEmail] = React.useState("");

  React.useEffect(() => {
    try {
      setEmail(localStorage.getItem(EMAIL_STORAGE_KEY) ?? "");
    } catch {}
  }, []);

  React.useEffect(() => {
    if (state.ok && state.email) {
      try {
        localStorage.setItem(EMAIL_STORAGE_KEY, state.email);
        sessionStorage.setItem(EMAIL_STORAGE_KEY, state.email);
      } catch {}
      router.push("/connexion/verifier");
    }
  }, [state, router]);

  const message = state.error ?? error;

  return (
    <form action={action} className="space-y-3" noValidate>
      {next && <input type="hidden" name="next" value={next} />}
      <label htmlFor="email" className="text-sm font-medium">
        Adresse e-mail
      </label>
      <Input
        id="email"
        name="email"
        type="email"
        autoComplete="email"
        inputMode="email"
        autoFocus
        required
        placeholder="prenom@entreprise.fr"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        leading={<Mail />}
        className="sm:[&_input]:h-10"
        aria-invalid={message ? true : undefined}
        aria-describedby={message ? "email-error" : undefined}
      />
      {message && (
        <p id="email-error" role="alert" className="text-sm text-danger">
          {message}
        </p>
      )}
      <Button type="submit" variant="primary" size="lg" className="w-full" loading={pending}>
        Recevoir un lien de connexion
        <ArrowRight />
      </Button>
    </form>
  );
}
