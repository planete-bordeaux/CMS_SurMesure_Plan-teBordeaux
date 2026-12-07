"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Check, Copy, Eye, EyeOff, KeyRound, MoreHorizontal, UserMinus, UserPlus } from "lucide-react";
import { toast } from "sonner";
import type { MemberRow } from "@/server/services/members";
import { changeMemberRoleAction, inviteMemberAction, memberLinkAction, removeMemberAction } from "@/server/actions/members";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { PASSWORD_MIN, passwordProblem } from "@/lib/auth/password-policy";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, fieldAria } from "@/components/app/field";
import { EmptyState } from "@/components/app/empty-state";
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from "@/lib/security/permissions";
import { formatDate } from "@/lib/i18n";

const inviteSchema = z.object({
  email: z.email("Adresse e-mail invalide."),
  name: z.string().max(80).optional(),
  role: z.enum(["editor", "viewer"]),
  password: z.string().max(256).optional(),
});
type InviteValues = z.infer<typeof inviteSchema>;

/** Lien d'activation à transmettre à la personne (CMS verrouillé : aucun e-mail n'est envoyé). */
export function InviteLink({ url, email }: { url: string; email: string }) {
  const [copied, setCopied] = React.useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Copie impossible : sélectionnez le lien et copiez-le.");
    }
  };
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted">
        Envoyez ce lien à <span className="font-medium text-foreground">{email}</span> (message, e-mail…). Il sert une seule fois et
        reste valable 7 jours : la personne y choisit son mot de passe, puis se connecte avec son adresse e-mail.
      </p>
      <div className="flex gap-2">
        <Input readOnly value={url} aria-label="Lien d'activation" onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
        <Button type="button" onClick={copy} aria-label="Copier le lien">
          {copied ? <Check /> : <Copy />} {copied ? "Copié" : "Copier"}
        </Button>
      </div>
    </div>
  );
}

function InviteDialog({
  siteSlug,
  siteName,
  passwordMode,
  open,
  onOpenChange,
}: {
  siteSlug: string;
  siteName: string;
  passwordMode: boolean;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const router = useRouter();
  const [link, setLink] = React.useState<{ url: string; email: string } | null>(null);
  // CMS verrouillé : mot de passe choisi ici (compte activé tout de suite) plutôt qu'un lien d'activation.
  const [choosePassword, setChoosePassword] = React.useState(false);
  const [showPassword, setShowPassword] = React.useState(false);
  const [created, setCreated] = React.useState<string | null>(null);
  const form = useForm<InviteValues>({ resolver: zodResolver(inviteSchema), defaultValues: { email: "", name: "", role: "editor" } });
  const [serverError, setServerError] = React.useState<string>();

  React.useEffect(() => {
    if (open) {
      form.reset({ email: "", name: "", role: "editor", password: "" });
      setServerError(undefined);
      setLink(null);
      setCreated(null);
      setChoosePassword(false);
      setShowPassword(false);
    }
  }, [open, form]);

  const submit = form.handleSubmit(async (values) => {
    if (choosePassword) {
      const problem = passwordProblem(values.password ?? "", { email: values.email, name: values.name });
      if (problem) {
        setServerError(undefined);
        form.setError("password", { message: problem });
        return;
      }
    }
    const result = await inviteMemberAction(siteSlug, { ...values, password: choosePassword ? values.password : undefined });
    if (!result.ok) {
      setServerError(result.error);
      return;
    }
    router.refresh();
    if (result.data.passwordSet) {
      form.setValue("password", "");
      setCreated(values.email.trim().toLowerCase());
      return;
    }
    if (result.data.inviteUrl) {
      setLink({ url: result.data.inviteUrl, email: values.email.trim().toLowerCase() });
      return;
    }
    toast.success(passwordMode ? "Accès ajouté" : "Invitation envoyée", {
      description: passwordMode
        ? `${values.email} a déjà un compte : ${siteName} apparaît maintenant dans sa liste de sites.`
        : `${values.email} a reçu un lien pour accéder à ${siteName}.`,
    });
    onOpenChange(false);
  });

  const role = form.watch("role");
  const emailError = form.formState.errors.email?.message ?? serverError;

  if (created) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Compte créé</DialogTitle>
            <DialogDescription>Accès à {siteName} uniquement.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-2 pb-4 text-sm text-muted">
            <p>
              <span className="font-medium text-foreground">{created}</span> peut se connecter dès maintenant avec le mot de passe que vous avez choisi, sur{" "}
              <span className="font-mono text-xs text-foreground">{typeof window !== "undefined" ? `${window.location.origin}/connexion` : "/connexion"}</span>.
            </p>
            <p>Transmettez le mot de passe par un autre canal que l&apos;adresse (par exemple par téléphone ou SMS). Pour le changer plus tard : menu « … » du membre › lien pour changer de mot de passe.</p>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="primary" onClick={() => onOpenChange(false)}>
              Terminé
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  if (link) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invitation prête</DialogTitle>
            <DialogDescription>Accès à {siteName} uniquement.</DialogDescription>
          </DialogHeader>
          <DialogBody className="pb-4">
            <InviteLink url={link.url} email={link.email} />
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="primary" onClick={() => onOpenChange(false)}>
              Terminé
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>Inviter une personne</DialogTitle>
            <DialogDescription>
              {passwordMode
                ? choosePassword
                  ? `Vous choisissez son mot de passe : le compte est activé tout de suite. Elle n'aura accès qu'à ${siteName}.`
                  : `Vous obtiendrez un lien d'activation à lui transmettre : elle choisira son mot de passe. Elle n'aura accès qu'à ${siteName}.`
                : "Elle recevra un e-mail avec un lien de connexion, sans mot de passe à créer."}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4 pb-4">
            <Field id="invite-email" label="Adresse e-mail" required error={emailError}>
              <Input {...fieldAria("invite-email", { error: emailError })} type="email" placeholder="prenom@hotel.fr" autoFocus {...form.register("email")} />
            </Field>
            <Field id="invite-name" label="Nom" description="Facultatif : affiché dans l'historique.">
              <Input id="invite-name" placeholder="Claire Martin" {...form.register("name")} />
            </Field>
            {passwordMode && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Checkbox id="invite-choose-password" checked={choosePassword} onCheckedChange={(checked) => setChoosePassword(checked === true)} />
                  <label htmlFor="invite-choose-password" className="cursor-pointer text-sm">
                    Choisir le mot de passe moi-même (sinon, lien d&apos;activation)
                  </label>
                </div>
                {choosePassword && (
                  <Field id="invite-password" label="Mot de passe" required description={`${PASSWORD_MIN} caractères minimum : une phrase de passe est idéale.`} error={form.formState.errors.password?.message}>
                    <Input
                      {...fieldAria("invite-password", { error: form.formState.errors.password?.message, description: true })}
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      {...form.register("password")}
                      trailing={
                        <button
                          type="button"
                          onClick={() => setShowPassword((value) => !value)}
                          aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                          className="mr-1 grid size-7 place-items-center rounded-md text-subtle hover:text-foreground focus-ring"
                        >
                          {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                        </button>
                      }
                    />
                  </Field>
                )}
              </div>
            )}
            <fieldset className="space-y-2">
              <legend className="mb-1.5 text-sm font-medium">Rôle</legend>
              <RadioGroup value={role} onValueChange={(v) => form.setValue("role", v as InviteValues["role"])} className="gap-2">
                {(["editor", "viewer"] as const).map((r) => (
                  <label
                    key={r}
                    className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 transition-colors has-[[data-state=checked]]:border-accent has-[[data-state=checked]]:bg-accent-soft"
                  >
                    <RadioGroupItem value={r} className="mt-0.5" />
                    <span>
                      <span className="block text-sm font-medium">{ROLE_LABELS[r]}</span>
                      <span className="block text-xs text-muted">{ROLE_DESCRIPTIONS[r]}</span>
                    </span>
                  </label>
                ))}
              </RadioGroup>
            </fieldset>
          </DialogBody>
          <DialogFooter>
            <Button type="button" onClick={() => onOpenChange(false)}>
              Annuler
            </Button>
            <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
              {passwordMode ? (choosePassword ? "Créer le compte" : "Créer l'invitation") : "Envoyer l'invitation"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function MembersPanel({
  siteSlug,
  siteName,
  members,
  canManage,
  passwordMode = false,
}: {
  siteSlug: string;
  siteName: string;
  members: MemberRow[];
  canManage: boolean;
  /** CMS verrouillé : invitations par lien d'activation à transmettre (pas d'e-mail). */
  passwordMode?: boolean;
}) {
  const router = useRouter();
  const [inviting, setInviting] = React.useState(false);
  const [linkFor, setLinkFor] = React.useState<{ member: MemberRow; url: string } | null>(null);
  const [removing, setRemoving] = React.useState<MemberRow | null>(null);
  const clients = members.filter((m) => !m.viaAgency);
  const agency = members.filter((m) => m.viaAgency);

  const changeRole = async (member: MemberRow, role: "editor" | "viewer") => {
    const result = await changeMemberRoleAction(siteSlug, { userId: member.userId, role });
    if (!result.ok) toast.error(result.error);
    else {
      toast.success(`${member.name} est maintenant ${ROLE_LABELS[role].toLowerCase()}.`);
      router.refresh();
    }
  };

  const newLink = async (member: MemberRow) => {
    const result = await memberLinkAction(siteSlug, { userId: member.userId });
    if (!result.ok) toast.error(result.error);
    else setLinkFor({ member, url: result.data.inviteUrl });
  };

  const remove = async () => {
    if (!removing) return;
    const result = await removeMemberAction(siteSlug, { userId: removing.userId });
    setRemoving(null);
    if (!result.ok) toast.error(result.error);
    else {
      toast.success(`${removing.name} n'a plus accès à ${siteName}.`);
      router.refresh();
    }
  };

  return (
    <div className="space-y-8">
      <section aria-labelledby="clients-title">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h2 id="clients-title" className="text-base font-semibold">
              Accès client
            </h2>
            <p className="text-sm text-muted">Les personnes qui modifient ou consultent ce site.</p>
          </div>
          {canManage && (
            <Button variant="primary" onClick={() => setInviting(true)}>
              <UserPlus /> Inviter
            </Button>
          )}
        </div>
        <Card className="overflow-hidden">
          {clients.length === 0 ? (
            <EmptyState
              size="sm"
              illustration="members"
              title="Personne pour l'instant"
              description={passwordMode ? "Invitez votre client : vous obtiendrez un lien d'activation à lui transmettre." : "Invitez votre client : il recevra un lien de connexion par e-mail."}
            />
          ) : (
            <ul className="divide-y divide-border">
              {clients.map((member) => (
                <li key={member.userId} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:flex-nowrap">
                  <Avatar name={member.name || member.email} size={34} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-sm font-medium">
                      <span className="truncate">{member.name}</span>
                      {member.isYou && <Badge>Vous</Badge>}
                      {member.pending && <Badge variant="warning">{passwordMode ? "Invitation en attente" : "Invitation envoyée"}</Badge>}
                    </p>
                    <p className="truncate text-xs text-muted">
                      {member.email} · depuis le {formatDate(member.since)}
                    </p>
                  </div>
                  {canManage && !member.isYou ? (
                    <div className="flex items-center gap-1">
                      <Select value={member.role} onValueChange={(v) => changeRole(member, v as "editor" | "viewer")}>
                        <SelectTrigger className="w-36" aria-label={`Rôle de ${member.name}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent align="end">
                          <SelectItem value="editor">{ROLE_LABELS.editor}</SelectItem>
                          <SelectItem value="viewer">{ROLE_LABELS.viewer}</SelectItem>
                        </SelectContent>
                      </Select>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" aria-label={`Plus d'actions pour ${member.name}`}>
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {passwordMode && (
                            <DropdownMenuItem onSelect={() => newLink(member)}>
                              <KeyRound /> {member.pending ? "Nouveau lien d'invitation" : "Lien pour changer de mot de passe"}
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(member)}>
                            <UserMinus /> Retirer l&apos;accès
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  ) : (
                    <Badge variant="outline">{ROLE_LABELS[member.role]}</Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>

      <section aria-labelledby="agency-title">
        <h2 id="agency-title" className="text-base font-semibold">
          Équipe de l&apos;agence
        </h2>
        <p className="mb-3 text-sm text-muted">Accès à tous les sites de l&apos;agence.</p>
        <Card className="overflow-hidden">
          <ul className="divide-y divide-border">
            {agency.map((member) => (
              <li key={member.userId} className="flex items-center gap-3 px-4 py-3">
                <Avatar name={member.name || member.email} size={34} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-sm font-medium">
                    <span className="truncate">{member.name}</span>
                    {member.isYou && <Badge>Vous</Badge>}
                  </p>
                  <p className="truncate text-xs text-muted">{member.email}</p>
                </div>
                <Badge variant="accent">{ROLE_LABELS[member.role]}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      </section>

      <InviteDialog siteSlug={siteSlug} siteName={siteName} passwordMode={passwordMode} open={inviting} onOpenChange={setInviting} />
      <Dialog open={linkFor !== null} onOpenChange={(open) => !open && setLinkFor(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Lien d&apos;activation pour {linkFor?.member.name}</DialogTitle>
            <DialogDescription>Les liens créés avant ne fonctionnent plus. Le mot de passe actuel reste valable tant que ce lien n&apos;est pas utilisé.</DialogDescription>
          </DialogHeader>
          <DialogBody className="pb-4">{linkFor && <InviteLink url={linkFor.url} email={linkFor.member.email} />}</DialogBody>
          <DialogFooter>
            <Button type="button" variant="primary" onClick={() => setLinkFor(null)}>
              Terminé
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogTitle>Retirer {removing?.name} ?</AlertDialogTitle>
          <AlertDialogDescription>
            Cette personne n&apos;aura plus accès à {siteName} (si c&apos;était son seul site, elle est déconnectée tout de suite). Son historique de
            modifications est conservé, et vous pourrez l&apos;inviter à nouveau.
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={remove}>
              Retirer l&apos;accès
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
