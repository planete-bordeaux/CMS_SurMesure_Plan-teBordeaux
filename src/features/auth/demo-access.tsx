"use client";

import { useFormStatus } from "react-dom";
import { ArrowRight, FlaskConical } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Spinner } from "@/components/ui/spinner";
import { demoSignIn } from "@/server/actions/auth";

type Account = { email: string; name: string; description: string };

function AccountButton({ account }: { account: Account }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      data-focus-ring
      className="group flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-surface-2 focus-ring disabled:opacity-70"
    >
      <Avatar name={account.name} size={32} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{account.name}</span>
        <span className="block truncate text-xs text-muted">{account.description}</span>
      </span>
      {pending ? <Spinner /> : <ArrowRight className="size-4 shrink-0 text-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />}
    </button>
  );
}

/** Accès démo de la version locale : entrer d'un clic avec un compte de démonstration. */
export function DemoAccess({ accounts, next }: { accounts: Account[]; next?: string }) {
  if (accounts.length === 0) return null;
  return (
    <section aria-labelledby="demo-access-title" className="mt-8">
      <div className="mb-4 flex items-center gap-3 text-xs text-subtle" aria-hidden>
        <span className="h-px flex-1 bg-border" />
        ou
        <span className="h-px flex-1 bg-border" />
      </div>
      <div className="rounded-xl border border-dashed border-border-strong bg-surface p-3">
        <div className="flex items-start gap-2.5 px-1.5 pt-0.5 pb-2">
          <FlaskConical className="mt-0.5 size-4 shrink-0 text-accent-text" aria-hidden />
          <div className="min-w-0 flex-1">
            <h2 id="demo-access-title" className="flex items-center gap-2 text-sm font-semibold">
              Accès démo
              <span className="rounded-full bg-accent-soft px-1.5 py-px text-[11px] font-medium text-accent-text">Version locale</span>
            </h2>
            <p className="mt-0.5 text-xs text-muted">Entrez sans e-mail avec un compte de démonstration.</p>
          </div>
        </div>
        <ul className="space-y-0.5">
          {accounts.map((account) => (
            <li key={account.email}>
              <form action={demoSignIn}>
                <input type="hidden" name="email" value={account.email} />
                {next && <input type="hidden" name="next" value={next} />}
                <AccountButton account={account} />
              </form>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
