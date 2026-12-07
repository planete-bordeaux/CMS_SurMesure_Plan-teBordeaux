"use client";

import * as React from "react";
import { KeyRound, Plus, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { InviteLink } from "@/features/members/members-panel";
import { clientSpaceLinkAction, createClientSpaceAction } from "@/server/actions/client-spaces";
import { t, tn } from "@/lib/i18n";

export type ClientSpace = {
  id: string;
  name: string;
  sites: number;
  admins: Array<{ userId: string; email: string; name: string }>;
};

/**
 * Espaces clients (agence) : un espace par client, où son administrateur connecte lui-même ses sites depuis son
 * GitHub et invite ses collègues, sans voir les autres clients. L'agence en reste propriétaire.
 */
export function ClientSpaces({ spaces }: { spaces: ClientSpace[] }) {
  const [open, setOpen] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [link, setLink] = React.useState<{ url: string; email: string } | null>(null);
  const [form, setForm] = React.useState({ name: "", email: "", personName: "" });

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setPending(true);
    const result = await createClientSpaceAction(form);
    setPending(false);
    if (!result.ok) return void toast.error(result.error);
    toast.success(t("spaces.created", { name: form.name }));
    if (result.data.inviteUrl) setLink({ url: result.data.inviteUrl, email: form.email.trim().toLowerCase() });
    else setOpen(false);
  };
  const newLink = async (space: ClientSpace, admin: ClientSpace["admins"][number]) => {
    const result = await clientSpaceLinkAction({ organizationId: space.id, userId: admin.userId });
    if (!result.ok) return void toast.error(result.error);
    setForm((f) => ({ ...f, email: admin.email }));
    setLink({ url: result.data.inviteUrl, email: admin.email });
    setOpen(true);
  };

  return (
    <section className="mt-14" aria-labelledby="espaces-clients" data-client-spaces>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="espaces-clients" className="text-lg font-semibold">
            {t("spaces.title")}
          </h2>
          <p className="max-w-2xl text-sm text-muted">{t("spaces.intro")}</p>
        </div>
        <Button
          variant="secondary"
          onClick={() => {
            setForm({ name: "", email: "", personName: "" });
            setLink(null);
            setOpen(true);
          }}
        >
          <Plus /> {t("spaces.new")}
        </Button>
      </div>
      {spaces.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {spaces.map((space) => (
            <li key={space.id} className="rounded-xl border border-border bg-surface p-4 shadow-xs">
              <p className="flex items-center gap-2 font-medium">
                <UsersRound className="size-4 text-muted" aria-hidden /> {space.name}
              </p>
              <p className="mt-1 text-xs text-muted">{tn("spaces.sites", space.sites)}</p>
              <ul className="mt-3 space-y-1.5">
                {space.admins.map((admin) => (
                  <li key={admin.userId} className="flex items-center justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate" title={admin.email}>
                      {admin.name || admin.email}
                    </span>
                    <Button size="xs" variant="ghost" onClick={() => newLink(space, admin)} title={t("spaces.newLink")}>
                      <KeyRound /> {t("spaces.link")}
                    </Button>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{link ? t("spaces.linkTitle") : t("spaces.new")}</DialogTitle>
            <DialogDescription>{link ? t("spaces.linkText") : t("spaces.dialogText")}</DialogDescription>
          </DialogHeader>
          {link ? (
            <DialogBody className="pb-5">
              <InviteLink url={link.url} email={link.email} />
            </DialogBody>
          ) : (
            <form onSubmit={submit} id="espace-client" className="space-y-4 px-5 pb-2">
              <label className="block space-y-1.5 text-sm font-medium">
                <span>{t("spaces.name")}</span>
                <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Maisons & Hôtels Sibuet" />
              </label>
              <label className="block space-y-1.5 text-sm font-medium">
                <span>{t("spaces.email")}</span>
                <Input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="prenom@client.fr" />
              </label>
              <label className="block space-y-1.5 text-sm font-medium">
                <span>{t("spaces.personName")}</span>
                <Input value={form.personName} onChange={(e) => setForm({ ...form, personName: e.target.value })} />
              </label>
            </form>
          )}
          <DialogFooter>
            {link ? (
              <Button onClick={() => setOpen(false)}>{t("common.close")}</Button>
            ) : (
              <>
                <Button variant="ghost" onClick={() => setOpen(false)}>
                  {t("common.cancel")}
                </Button>
                <Button type="submit" form="espace-client" variant="primary" loading={pending}>
                  {t("spaces.create")}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
