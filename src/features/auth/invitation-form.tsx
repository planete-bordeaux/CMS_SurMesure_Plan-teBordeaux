"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, KeyRound, Mail, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PASSWORD_MIN, passwordProblem } from "@/lib/auth/password-policy";
import { acceptInvitationAction } from "@/server/actions/invitation";

/**
 * Activation d'un compte invité : nom, mot de passe (règles du compte d'administration), confirmation. Une fois le
 * compte activé, la personne est connectée directement (même passage que le formulaire de connexion).
 */
export function InvitationForm({ token, email, name: initialName }: { token: string; email: string; name: string }) {
  const router = useRouter();
  const [name, setName] = React.useState(initialName);
  const [password, setPassword] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [show, setShow] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const problem = passwordProblem(password, { email, name });
    if (problem) return setError(problem);
    if (password !== confirm) return setError("Les deux mots de passe ne sont pas identiques.");
    setError(null);
    setPending(true);
    try {
      const result = await acceptInvitationAction({ token, name, password });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const response = await fetch("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
        credentials: "same-origin",
      });
      setPassword("");
      setConfirm("");
      router.replace(response.ok ? "/" : "/connexion");
      router.refresh();
    } catch {
      setError("Activation impossible pour le moment. Réessayez dans un instant.");
    } finally {
      setPending(false);
    }
  };

  const toggle = (
    <button
      type="button"
      onClick={() => setShow((value) => !value)}
      aria-label={show ? "Masquer le mot de passe" : "Afficher le mot de passe"}
      className="mr-1 grid size-7 place-items-center rounded-md text-subtle hover:text-foreground focus-ring"
    >
      {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
    </button>
  );

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <label htmlFor="invite-email" className="text-sm font-medium">
          Adresse e-mail
        </label>
        <Input id="invite-email" name="email" type="email" autoComplete="username" value={email} readOnly leading={<Mail />} className="sm:[&_input]:h-10" />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="invite-name" className="text-sm font-medium">
          Nom
        </label>
        <Input id="invite-name" name="name" autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} leading={<User />} className="sm:[&_input]:h-10" />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="invite-password" className="text-sm font-medium">
          Mot de passe
        </label>
        <Input
          id="invite-password"
          name="password"
          type={show ? "text" : "password"}
          autoComplete="new-password"
          autoFocus
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          leading={<KeyRound />}
          trailing={toggle}
          className="sm:[&_input]:h-10"
          aria-invalid={error ? true : undefined}
          aria-describedby="invite-password-hint"
        />
        <p id="invite-password-hint" className="text-xs text-muted">
          {PASSWORD_MIN} caractères minimum : une phrase de passe est idéale.
        </p>
      </div>
      <div className="space-y-1.5">
        <label htmlFor="invite-confirm" className="text-sm font-medium">
          Confirmez le mot de passe
        </label>
        <Input
          id="invite-confirm"
          name="confirm"
          type={show ? "text" : "password"}
          autoComplete="new-password"
          required
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          leading={<KeyRound />}
          className="sm:[&_input]:h-10"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "invite-error" : undefined}
        />
      </div>
      {error && (
        <p id="invite-error" role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <Button type="submit" variant="primary" size="lg" className="w-full" loading={pending}>
        Activer mon accès
        <ArrowRight />
      </Button>
    </form>
  );
}
