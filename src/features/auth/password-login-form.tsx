"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, KeyRound, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Chemin interne sûr pour la redirection après connexion (jamais d'URL externe). */
function safeNext(next?: string) {
  return next && /^\/(?!\/)[\w\-./?=&%]*$/.test(next) && !next.startsWith("/connexion") ? next : "/";
}

/**
 * Connexion par e-mail et mot de passe (CMS verrouillé). La requête part vers /api/auth/sign-in/email : elle passe
 * donc par la limitation de débit et le blocage après échecs. Messages volontairement identiques quel que soit
 * l'échec (adresse inconnue, mauvais mot de passe, adresse non autorisée).
 */
export function PasswordLoginForm({ next }: { next?: string }) {
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [show, setShow] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pending) return;
    setError(null);
    if (!email.trim() || !password) {
      setError("Entrez votre adresse e-mail et votre mot de passe.");
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
        credentials: "same-origin",
      });
      if (response.ok) {
        setPassword("");
        router.replace(safeNext(next));
        router.refresh();
        return;
      }
      setError(
        response.status === 429
          ? "Trop de tentatives. Patientez quelques minutes avant de réessayer."
          : "Adresse e-mail ou mot de passe incorrect.",
      );
    } catch {
      setError("Connexion impossible pour le moment. Réessayez dans un instant.");
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <label htmlFor="email" className="text-sm font-medium">
          Adresse e-mail
        </label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          inputMode="email"
          autoFocus
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          leading={<Mail />}
          className="sm:[&_input]:h-10"
          aria-invalid={error ? true : undefined}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="password" className="text-sm font-medium">
          Mot de passe
        </label>
        <Input
          id="password"
          name="password"
          type={show ? "text" : "password"}
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          leading={<KeyRound />}
          trailing={
            <button
              type="button"
              onClick={() => setShow((value) => !value)}
              aria-label={show ? "Masquer le mot de passe" : "Afficher le mot de passe"}
              className="mr-1 grid size-7 place-items-center rounded-md text-subtle hover:text-foreground focus-ring"
            >
              {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          }
          className="sm:[&_input]:h-10"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "login-error" : undefined}
        />
      </div>
      {error && (
        <p id="login-error" role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <Button type="submit" variant="primary" size="lg" className="w-full" loading={pending}>
        Se connecter
        <ArrowRight />
      </Button>
    </form>
  );
}
