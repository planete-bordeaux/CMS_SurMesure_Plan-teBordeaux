"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Copy, ExternalLink, FolderGit2, HardDrive, Lock, RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";
import {
  connectSiteAction,
  createTestBranchAction,
  installUrlAction,
  prepareAppManifestAction,
  listBranchesAction,
  listRepositoriesAction,
  migratePagesCmsAction,
  validateRepositoryAction,
} from "@/server/actions/connect";
import type { RepoValidation } from "@/server/services/connect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field } from "@/components/app/field";
import { ColorInput } from "@/components/app/color-input";
import { GithubIcon } from "@/components/app/github-icon";
import { ConfigReport } from "./config-report";
import { cn } from "@/lib/utils";
import { formatRelative } from "@/lib/i18n";

type Repo = { owner: string; name: string; fullName: string; private: boolean; defaultBranch: string; updatedAt: string | null };

function Step({ n, title, done, active, children }: { n: number; title: string; done?: boolean; active?: boolean; children?: React.ReactNode }) {
  return (
    <li className="relative pb-8 pl-12 last:pb-0">
      <span className="absolute top-8 bottom-0 left-[15px] w-px bg-border" aria-hidden />
      <span
        className={cn(
          "absolute top-0 left-0 grid size-8 place-items-center rounded-full text-sm font-semibold ring-1",
          done ? "bg-accent text-accent-foreground ring-accent" : active ? "bg-surface text-foreground ring-foreground" : "bg-surface-2 text-subtle ring-border",
        )}
      >
        {done ? <CheckCircle2 className="size-4" /> : n}
      </span>
      <h2 className={cn("pt-1 text-base font-semibold", !active && !done && "text-subtle")}>{title}</h2>
      {(active || done) && children && <div className="mt-3">{children}</div>}
    </li>
  );
}

function starterConfig(name: string) {
  return `# triaina.config.yml — décrit ce que le client peut modifier dans le CMS.
site:
  name: ${name}
  url: https://www.exemple.fr
  locales: [fr]

media:
  dir: public/images        # dossier des médias dans le dépôt
  public_path: /images      # chemin écrit dans le contenu
  max_size_mb: 10

content:
  - name: reglages
    label: Coordonnées
    type: file
    path: content/reglages.json
    fields:
      - { name: telephone, label: Téléphone, type: string }
      - { name: email, label: E-mail, type: email }
`;
}

/** Création de la GitHub App en un clic : GitHub affiche une page de confirmation, puis revient au CMS. */
function CreateGithubApp({ canCreate }: { canCreate: boolean }) {
  const [kind, setKind] = React.useState<"organization" | "user">("organization");
  const [owner, setOwner] = React.useState("TriainaFR");
  const [name, setName] = React.useState("Planète Bordeaux CMS");
  const [pending, setPending] = React.useState(false);

  if (!canCreate) {
    return (
      <div className="mt-4 rounded-xl border border-dashed border-border-strong bg-surface p-4 text-sm text-muted">
        La GitHub App n&apos;est pas encore créée. Demandez au propriétaire de l&apos;agence de la créer depuis cet écran.
      </div>
    );
  }

  const create = async () => {
    setPending(true);
    // Le CMS peut ne pas répondre (redémarrage en cours) : on le dit au lieu de tourner indéfiniment.
    const result = await prepareAppManifestAction({ owner, kind, name }).catch(() => ({
      ok: false as const,
      error: "Le CMS n'a pas répondu (redémarrage en cours ?). Rechargez la page et réessayez.",
    }));
    if (!result.ok) {
      setPending(false);
      toast.error(result.error);
      return;
    }
    // Formulaire POST vers GitHub (flux « manifest ») : rien n'est saisi à la main.
    const form = document.createElement("form");
    form.method = "post";
    form.action = result.data.action;
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = "manifest";
    input.value = result.data.manifest;
    form.appendChild(input);
    document.body.appendChild(form);
    form.submit();
  };

  return (
    <div className="mt-4 space-y-4 rounded-xl border border-border bg-surface p-4 shadow-xs">
      <div>
        <p className="text-sm font-medium">Créer l&apos;application GitHub « Planète Bordeaux CMS »</p>
        <p className="mt-1 text-xs text-muted">
          GitHub vous demandera de confirmer, puis vous ramènera ici. Permissions minimales : contenu (lecture/écriture) ; métadonnées, checks, statuts et déploiements (lecture).
          Vous choisirez ensuite précisément les dépôts autorisés.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-[160px_1fr_1fr]">
        <Field id="gh-kind" label="Type de compte">
          <Select value={kind} onValueChange={(v) => setKind(v as typeof kind)}>
            <SelectTrigger id="gh-kind">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="organization">Organisation</SelectItem>
              <SelectItem value="user">Compte personnel</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field id="gh-owner" label={kind === "organization" ? "Organisation GitHub" : "Compte GitHub"}>
          <Input id="gh-owner" value={owner} onChange={(e) => setOwner(e.target.value)} disabled={kind === "user"} className="font-mono" />
        </Field>
        <Field id="gh-name" label="Nom de l'application">
          <Input id="gh-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </div>
      <Button variant="primary" onClick={create} loading={pending}>
        <GithubIcon className="size-4" /> Créer sur GitHub
      </Button>
    </div>
  );
}

export function ConnectWizard({
  context,
  initialInstallation,
  error,
  created,
}: {
  context: {
    organizationId: string;
    organizations: Array<{ id: string; name: string }>;
    github: boolean;
    appSlug: string | null;
    canCreateApp: boolean;
    installations: Array<{ id: number; account: string; type: string; organizationId: string }>;
    localAllowed: boolean;
  };
  initialInstallation?: number;
  error?: string;
  created?: boolean;
}) {
  const router = useRouter();
  const [source, setSource] = React.useState<"github" | "local">("github");
  // Espace (agence ou espace client) où le site sera rangé : ses comptes GitHub seulement.
  const [space, setSpace] = React.useState<string>(
    context.installations.find((i) => i.id === initialInstallation)?.organizationId ?? context.organizationId,
  );
  const spaceInstallations = context.installations.filter((i) => i.organizationId === space);
  const [installation, setInstallation] = React.useState<number | null>(initialInstallation ?? spaceInstallations[0]?.id ?? null);
  const [repos, setRepos] = React.useState<Repo[] | null>(null);
  const [repoQuery, setRepoQuery] = React.useState("");
  const [repo, setRepo] = React.useState<Repo | null>(null);
  const [branches, setBranches] = React.useState<string[]>([]);
  const [branch, setBranch] = React.useState("");
  const [localPath, setLocalPath] = React.useState(".data/repos/");
  const [validation, setValidation] = React.useState<RepoValidation | null>(null);
  const [checking, setChecking] = React.useState(false);
  const [form, setForm] = React.useState({ name: "", url: "", previewUrl: "", accentColor: "#bf1818" });
  const [connecting, setConnecting] = React.useState(false);
  const [formError, setFormError] = React.useState<string>();

  const [newBranch, setNewBranch] = React.useState("triaina-cms-test");
  const [creatingBranch, setCreatingBranch] = React.useState(false);

  React.useEffect(() => {
    if (error === "creation") toast.error("La création de la GitHub App n'a pas abouti. Recommencez.");
    else if (error) toast.error("L'installation GitHub n'a pas pu être finalisée. Recommencez.");
    if (created) toast.success("GitHub App créée", { description: "Installez-la maintenant sur le dépôt du client." });
  }, [error, created]);

  const createBranch = async () => {
    if (!repo || !installation) return;
    setCreatingBranch(true);
    const result = await createTestBranchAction({ installationId: installation, owner: repo.owner, repo: repo.name, from: repo.defaultBranch, name: newBranch });
    setCreatingBranch(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setBranches((b) => [...b, result.data.name]);
    setBranch(result.data.name);
    setValidation(null);
    toast.success(`Branche « ${result.data.name} » créée depuis ${repo.defaultBranch}`);
  };

  // Dépôts de l'installation choisie.
  React.useEffect(() => {
    if (source !== "github" || !installation) return;
    setRepos(null);
    setRepo(null);
    listRepositoriesAction(installation).then((r) => (r.ok ? setRepos(r.data) : (toast.error(r.error), setRepos([]))));
  }, [installation, source]);

  // Branches du dépôt choisi.
  React.useEffect(() => {
    if (!repo || !installation) return;
    setBranches([]);
    setBranch(repo.defaultBranch);
    setValidation(null);
    listBranchesAction({ installationId: installation, owner: repo.owner, repo: repo.name }).then((r) => r.ok && setBranches(r.data));
  }, [repo, installation]);

  const check = async () => {
    setChecking(true);
    const result =
      source === "github" && repo && installation
        ? await validateRepositoryAction({ kind: "github", installationId: installation, owner: repo.owner, repo: repo.name, branch })
        : await validateRepositoryAction({ kind: "local", path: localPath, branch: branch || "main" });
    setChecking(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setValidation(result.data);
    setForm((f) => ({
      ...f,
      name: f.name || result.data.suggestion.name,
      url: f.url || result.data.suggestion.url || "",
      previewUrl: f.previewUrl || result.data.suggestion.previewUrl || "",
    }));
  };

  const connect = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnecting(true);
    setFormError(undefined);
    const result = await connectSiteAction({
      ...form,
      source:
        source === "github" && repo && installation
          ? { kind: "github", installationId: installation, owner: repo.owner, repo: repo.name, branch }
          : { kind: "local", path: localPath, branch: branch || "main" },
    });
    setConnecting(false);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    toast.success(`${form.name} est connecté`, { description: "Invitez maintenant votre client depuis l'écran Membres." });
    router.push(`/sites/${result.data.slug}`);
  };

  const migrate = async () => {
    setChecking(true);
    const result = await migratePagesCmsAction(
      source === "github" && repo && installation
        ? { kind: "github", installationId: installation, owner: repo.owner, repo: repo.name, branch }
        : { kind: "local", path: localPath, branch: branch || "main" },
    );
    setChecking(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success("Configuration créée depuis Pages CMS", { description: "Le fichier triaina.config.yml a été ajouté au dépôt." });
    await check();
  };

  const installApp = async () => {
    const result = await installUrlAction(space);
    if (result.ok && result.data.url) window.location.href = result.data.url;
    else toast.error(result.ok ? "GITHUB_APP_SLUG n'est pas configuré." : result.error);
  };

  const repoChosen = source === "github" ? Boolean(repo && branch) : Boolean(localPath.trim());
  const valid = Boolean(validation?.result?.ok);
  const filteredRepos = (repos ?? []).filter((r) => r.fullName.toLowerCase().includes(repoQuery.toLowerCase()));

  return (
    <ol className="mt-8">
      <Step n={1} title="Source du contenu" active done={repoChosen}>
        <div role="radiogroup" className="grid gap-3 sm:grid-cols-2">
          {(
            [
              ["github", GithubIcon, "GitHub", "Le dépôt du site client, via la GitHub App Planète Bordeaux CMS.", true],
              ["local", HardDrive, "Dépôt local", "Développement et démonstrations, sans GitHub.", context.localAllowed],
            ] as const
          ).map(([value, Icon, label, description, enabled]) =>
            enabled ? (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={source === value}
                onClick={() => {
                  setSource(value);
                  setValidation(null);
                  setBranch(value === "local" ? "main" : "");
                }}
                data-focus-ring
                className="flex items-start gap-3 rounded-xl border border-border bg-surface p-4 text-left shadow-xs transition-colors focus-ring hover:border-border-strong aria-checked:border-accent aria-checked:bg-accent-soft"
              >
                <Icon className="mt-0.5 size-5 shrink-0" />
                <span>
                  <span className="block text-sm font-medium">{label}</span>
                  <span className="mt-0.5 block text-xs text-muted">{description}</span>
                </span>
              </button>
            ) : null,
          )}
        </div>

        {source === "github" && !context.github && <CreateGithubApp canCreate={context.canCreateApp} />}

        {source === "github" && context.github && (
          <div className="mt-5 space-y-5">
            {context.organizations.length > 1 && (
              <label className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted">Espace :</span>
                <select
                  value={space}
                  onChange={(e) => {
                    setSpace(e.target.value);
                    setInstallation(context.installations.find((i) => i.organizationId === e.target.value)?.id ?? null);
                    setRepos(null);
                    setRepo(null);
                    setValidation(null);
                  }}
                  className="h-8 rounded-md border border-border bg-surface px-2 text-sm focus-ring"
                  data-space-select
                >
                  {context.organizations.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted">Compte GitHub :</span>
              {spaceInstallations.map((i) => (
                <button
                  key={i.id}
                  type="button"
                  onClick={() => setInstallation(i.id)}
                  aria-pressed={installation === i.id}
                  data-focus-ring
                  className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-sm ring-1 ring-border transition-colors ring-inset focus-ring aria-pressed:bg-foreground aria-pressed:text-background"
                >
                  <GithubIcon className="size-3.5" /> {i.account}
                </button>
              ))}
              <Button size="sm" variant={spaceInstallations.length ? "ghost" : "primary"} onClick={installApp}>
                <ExternalLink /> {spaceInstallations.length ? "Autoriser d'autres dépôts" : "Installer la GitHub App sur un compte"}
              </Button>
            </div>

            {installation && (
              <div className="overflow-hidden rounded-xl border border-border bg-surface">
                <div className="border-b border-border p-2">
                  <Input value={repoQuery} onChange={(e) => setRepoQuery(e.target.value)} placeholder="Rechercher un dépôt…" leading={<Search />} aria-label="Rechercher un dépôt" />
                </div>
                <ul role="listbox" aria-label="Dépôts" className="max-h-72 overflow-y-auto scrollbar-thin">
                  {!repos
                    ? Array.from({ length: 4 }, (_, i) => (
                        <li key={i} className="px-4 py-3">
                          <Skeleton className="h-4 w-1/2" />
                        </li>
                      ))
                    : filteredRepos.map((r) => (
                        <li key={r.fullName}>
                          <button
                            type="button"
                            role="option"
                            aria-selected={repo?.fullName === r.fullName}
                            onClick={() => setRepo(r)}
                            className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors hover:bg-surface-2 aria-selected:bg-accent-soft"
                          >
                            <FolderGit2 className="size-4 shrink-0 text-subtle" />
                            <span className="min-w-0 flex-1 truncate font-medium">{r.fullName}</span>
                            {r.private && <Lock className="size-3.5 text-subtle" aria-label="Privé" />}
                            {r.updatedAt && <span className="shrink-0 text-xs text-subtle">{formatRelative(r.updatedAt)}</span>}
                          </button>
                        </li>
                      ))}
                  {repos && filteredRepos.length === 0 && <li className="px-4 py-6 text-center text-sm text-muted">Aucun dépôt accessible par l&apos;application.</li>}
                </ul>
              </div>
            )}

            {repo && (
              <div className="space-y-3">
                <Field id="branch" label="Branche" description="Chaque enregistrement crée un commit sur cette branche, et l'hébergeur qui la surveille republie le site.">
                  <Select value={branch} onValueChange={(v) => (setBranch(v), setValidation(null))}>
                    <SelectTrigger id="branch" className="sm:max-w-xs">
                      <SelectValue placeholder="Choisir une branche" />
                    </SelectTrigger>
                    <SelectContent>
                      {(branches.length ? branches : [repo.defaultBranch]).map((b) => (
                        <SelectItem key={b} value={b}>
                          {b}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <div className="flex flex-wrap items-end gap-2 rounded-lg bg-surface-2 p-3">
                  <Field id="new-branch" label="Ou créer une branche de test" description={`Copie de ${repo.defaultBranch} : vos essais ne touchent pas le site en ligne.`} className="min-w-56 flex-1">
                    <Input id="new-branch" value={newBranch} onChange={(e) => setNewBranch(e.target.value)} className="font-mono" />
                  </Field>
                  <Button onClick={createBranch} loading={creatingBranch} disabled={!newBranch.trim()} className="mb-5">
                    Créer la branche
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {source === "local" && (
          <div className="mt-5 grid gap-4 sm:grid-cols-[1fr_180px]">
            <Field id="local-path" label="Chemin du dépôt" description="Relatif au dossier du CMS, ou absolu.">
              <Input id="local-path" value={localPath} onChange={(e) => (setLocalPath(e.target.value), setValidation(null))} className="font-mono" />
            </Field>
            <Field id="local-branch" label="Branche">
              <Input id="local-branch" value={branch || "main"} onChange={(e) => (setBranch(e.target.value), setValidation(null))} className="font-mono" />
            </Field>
          </div>
        )}
      </Step>

      <Step n={2} title="Vérification de la configuration" active={repoChosen} done={valid}>
        <div className="space-y-4">
          <Button onClick={check} loading={checking} variant={validation ? "secondary" : "primary"}>
            <RefreshCw /> {validation ? "Revérifier" : "Vérifier le dépôt"}
          </Button>
          {validation && !validation.found && validation.pagesCms && (
            <div className="space-y-3 rounded-xl border border-accent bg-accent-soft/40 p-4">
              <p className="text-sm">
                Ce dépôt utilise <strong>Pages CMS</strong> (<code className="font-mono text-xs">.pages.yml</code>). Sa configuration peut être convertie
                automatiquement : mêmes contenus, mêmes champs.
              </p>
              {validation.pagesCms.notes.length > 0 && (
                <ul className="list-disc pl-5 text-xs text-muted">
                  {validation.pagesCms.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              )}
              <details className="text-sm">
                <summary className="cursor-pointer text-muted">Voir la configuration générée</summary>
                <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-surface p-3 font-mono text-xs leading-5">{validation.pagesCms.yaml}</pre>
              </details>
              <Button variant="primary" size="sm" onClick={migrate} loading={checking} disabled={!validation.pagesCms.valid}>
                Créer triaina.config.yml depuis Pages CMS
              </Button>
            </div>
          )}
          {validation && !validation.found && !validation.pagesCms && (
            <div className="space-y-3 rounded-xl border border-dashed border-border-strong bg-surface p-4">
              <p className="text-sm">
                Aucun fichier <code className="font-mono text-xs">triaina.config.yml</code> à la racine de ce dépôt. Ajoutez-le (modèle ci-dessous), puis revérifiez.
              </p>
              <pre className="max-h-64 overflow-auto rounded-lg bg-surface-2 p-3 font-mono text-xs leading-5">{starterConfig(form.name || "Mon site")}</pre>
              <Button
                size="sm"
                onClick={async () => {
                  await navigator.clipboard.writeText(starterConfig(form.name || "Mon site"));
                  toast.success("Modèle copié");
                }}
              >
                <Copy /> Copier le modèle
              </Button>
            </div>
          )}
          {validation?.result && !validation.result.ok && <ConfigReport issues={validation.result.issues} warnings={validation.result.warnings} />}
          {validation?.result?.ok && (
            <div className="rounded-xl border border-border bg-surface p-4">
              <p className="flex items-center gap-2 text-sm font-medium text-success">
                <CheckCircle2 className="size-4" /> Configuration valide
              </p>
              <ul className="mt-3 flex flex-wrap gap-1.5">
                {validation.result.config.content.map((entry) => (
                  <li key={entry.name}>
                    <Badge variant="outline">
                      {entry.label} · {entry.type === "collection" ? "collection" : "fichier"}
                    </Badge>
                  </li>
                ))}
              </ul>
              {validation.result.warnings.length > 0 && <ConfigReport issues={[]} warnings={validation.result.warnings} className="mt-3" />}
            </div>
          )}
        </div>
      </Step>

      <Step n={3} title="Le site" active={valid}>
        <form onSubmit={connect} className="space-y-4">
          <Field id="site-name" label="Nom" required error={formError}>
            <Input id="site-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="site-url" label="Adresse du site">
              <Input id="site-url" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://" />
            </Field>
            <Field id="site-preview" label="Adresse de prévisualisation">
              <Input id="site-preview" value={form.previewUrl} onChange={(e) => setForm({ ...form, previewUrl: e.target.value })} placeholder="https://…pages.dev" />
            </Field>
          </div>
          <Field id="site-accent" label="Couleur d'accent">
            <ColorInput id="site-accent" value={form.accentColor} onChange={(v) => setForm({ ...form, accentColor: v })} />
          </Field>
          <Button type="submit" variant="primary" size="lg" loading={connecting} disabled={!form.name.trim()}>
            Connecter le site
          </Button>
        </form>
      </Step>
    </ol>
  );
}
