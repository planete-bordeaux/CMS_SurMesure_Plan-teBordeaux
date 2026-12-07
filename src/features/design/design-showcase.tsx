"use client";

import * as React from "react";
import { Reorder } from "motion/react";
import { toast } from "sonner";
import {
  ArrowUpRight,
  Bold,
  ChevronDown,
  Copy,
  FileText,
  GripVertical,
  History,
  ImageIcon,
  Italic,
  Link2,
  List,
  MoreHorizontal,
  Plus,
  Search,
  Settings,
  Trash2,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Kbd } from "@/components/ui/kbd";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { Avatar } from "@/components/ui/avatar";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip } from "@/components/ui/tooltip";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Field, fieldAria } from "@/components/app/field";
import { StatusBadge, type DeployState } from "@/components/app/status-badge";
import { SaveBar, type SaveState } from "@/components/app/save-bar";
import { EmptyState } from "@/components/app/empty-state";
import { Illustration, type IllustrationName } from "@/components/app/illustrations";
import { Logo, LogoMark } from "@/components/app/logo";
import { ThemeSwitcher } from "@/components/app/theme-switcher";
import { ColorInput } from "@/components/app/color-input";
import { Dropzone } from "@/components/app/dropzone";
import { GooglePreview, SocialPreview } from "@/features/editor/previews";
import { accentTokens, contrastRatio } from "@/lib/color";
import { cn } from "@/lib/utils";
import { formatRelative, t } from "@/lib/i18n";

const ACCENTS = [
  { name: "Bordeaux", value: "#bf1818" },
  { name: "Triaina", value: "#2563eb" },
  { name: "Émeraude", value: "#0f766e" },
  { name: "Terracotta", value: "#c2410c" },
  { name: "Prune", value: "#7c3aed" },
  { name: "Or", value: "#eab308" },
  { name: "Encre", value: "#18181b" },
];

/** Rend les enfants deux fois : thème clair et thème sombre, côte à côte. */
function Both({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className="grid overflow-hidden rounded-xl border border-border lg:grid-cols-2">
      {(["light", "dark"] as const).map((scheme) => (
        <div
          key={scheme}
          data-scheme={scheme}
          className={cn("relative min-w-0 bg-background p-5 text-foreground sm:p-6", scheme === "dark" && "max-lg:border-t lg:border-l border-border", className)}
        >
          <span className="absolute top-2.5 right-3 text-[10px] font-medium tracking-[0.08em] text-subtle uppercase">
            {scheme === "light" ? t("theme.light") : t("theme.dark")}
          </span>
          {children}
        </div>
      ))}
    </div>
  );
}

function Section({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24 space-y-4">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="font-display text-3xl">{title}</h2>
        <a href={`#${id}`} className="text-xs text-subtle hover:text-muted">
          #{id}
        </a>
      </div>
      {description && <p className="-mt-2 max-w-2xl text-sm text-muted">{description}</p>}
      {children}
    </section>
  );
}

function Swatch({ name, token }: { name: string; token: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="size-8 shrink-0 rounded-md ring-1 ring-border ring-inset" style={{ background: `var(${token})` }} />
      <div className="min-w-0 leading-tight">
        <div className="text-xs font-medium">{name}</div>
        <div className="truncate font-mono text-[10px] text-subtle">{token}</div>
      </div>
    </div>
  );
}

const SAMPLE_ROWS = [
  { page: "Accueil", locale: "FR", title: "Hôtel Démo — Hôtel 4 étoiles au cœur d'Annecy", by: "Claire Martin", at: Date.now() - 1000 * 60 * 12, state: "success" as DeployState },
  { page: "Chambres & suites", locale: "FR", title: "Chambres et suites avec vue sur le lac", by: "Lucas", at: Date.now() - 1000 * 60 * 60 * 5, state: "pending" as DeployState },
  { page: "Restaurant", locale: "EN", title: "Lakeside restaurant — seasonal cuisine", by: "Hugo Bernard", at: Date.now() - 1000 * 60 * 60 * 30, state: "failure" as DeployState },
];

export function DesignShowcase() {
  const [accent, setAccent] = React.useState("#bf1818");
  const tokens = accentTokens(accent);
  const [saveState, setSaveState] = React.useState<SaveState>("dirty");
  const [seoTitle, setSeoTitle] = React.useState("Hôtel Démo — Hôtel 4 étoiles au bord du lac d'Annecy");
  const [seoDescription, setSeoDescription] = React.useState(
    "Au bord du lac d'Annecy, l'Hôtel Démo vous accueille dans 32 chambres lumineuses, un restaurant de saison et un spa ouvert sur les montagnes.",
  );
  const [color, setColor] = React.useState("#c2410c");
  const [items, setItems] = React.useState(["Bloc d'introduction", "Galerie photos", "Avis clients", "Réservation"]);
  const [open, setOpen] = React.useState(true);

  return (
    <div style={tokens as React.CSSProperties} className="min-h-dvh bg-background">
      <header className="sticky top-0 z-40 border-b border-border bg-[color-mix(in_oklab,var(--background)_82%,transparent)] backdrop-blur-lg">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4 sm:px-6">
          <Logo />
          <Badge variant="outline" className="max-sm:hidden">
            v0
          </Badge>
          <div className="ml-auto flex items-center gap-2">
            <ThemeSwitcher />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-16 px-4 py-10 sm:px-6 sm:py-14">
        <div className="space-y-4">
          <p className="text-xs font-medium tracking-[0.12em] text-accent-text uppercase">Planète Bordeaux × Triaina</p>
          <h1 className="font-display text-5xl sm:text-6xl">{t("design.title")}</h1>
          <p className="max-w-2xl text-md text-muted">{t("design.intro")}</p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <span className="text-sm font-medium">{t("design.accent")}</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {ACCENTS.map((a) => (
                <Tooltip key={a.value} content={`${a.name} · ${a.value}`}>
                  <button
                    type="button"
                    onClick={() => setAccent(a.value)}
                    aria-label={a.name}
                    aria-pressed={accent === a.value}
                    data-focus-ring
                    className="size-7 rounded-full ring-1 ring-black/10 ring-inset transition-transform duration-150 focus-ring hover:scale-110 aria-pressed:ring-2 aria-pressed:ring-foreground aria-pressed:ring-offset-2 aria-pressed:ring-offset-background"
                    style={{ background: a.value }}
                  />
                </Tooltip>
              ))}
            </div>
            <ColorInput value={accent} onChange={setAccent} />
            <span className="text-xs text-muted tabular-nums">
              Contraste du texte : {contrastRatio(tokens["--brand"], tokens["--brand-foreground"]).toFixed(1)}:1
            </span>
          </div>
          <nav className="flex flex-wrap gap-x-4 gap-y-1 pt-4 text-sm text-muted">
            {(
              ["colors", "typography", "buttons", "inputs", "choices", "feedback", "overlays", "data", "editor", "empty", "motion"] as const
            ).map((id) => (
              <a key={id} href={`#${id}`} className="hover:text-foreground">
                {t(`design.sections.${id}`)}
              </a>
            ))}
          </nav>
        </div>

        <Section id="colors" title={t("design.sections.colors")} description="Neutres chauds et rouge Bordeaux #BF1818 en clair, lie-de-vin #150E10 en sombre. Un seul jeu de variables grâce à light-dark().">
          <Both>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Swatch name="Fond" token="--background" />
              <Swatch name="Surface" token="--surface" />
              <Swatch name="Surface 2" token="--surface-2" />
              <Swatch name="Surface 3" token="--surface-3" />
              <Swatch name="Texte" token="--foreground" />
              <Swatch name="Texte atténué" token="--muted-foreground" />
              <Swatch name="Accent" token="--accent" />
              <Swatch name="Accent doux" token="--accent-soft" />
              <Swatch name="Succès" token="--success" />
              <Swatch name="Attention" token="--warning" />
              <Swatch name="Danger" token="--danger" />
              <Swatch name="Trait" token="--border-strong" />
            </div>
          </Both>
        </Section>

        <Section id="typography" title={t("design.sections.typography")} description="Manrope pour l'interface, Syne pour les titres (charte Bordeaux · Bordeaux Supérieur, comme Triaina), Geist Mono pour les chemins et identifiants.">
          <Both>
            <div className="space-y-4">
              <p className="font-display text-5xl leading-none">Bonjour Claire</p>
              <p className="font-display text-3xl text-muted">Vos sites, simplement.</p>
              <div className="space-y-1">
                <p className="text-2xl font-semibold tracking-[-0.02em]">Chambres & suites</p>
                <p className="text-lg font-medium tracking-[-0.01em]">Section SEO</p>
                <p className="text-base">Texte courant de l&apos;interface, 14 px, confortable et dense à la fois.</p>
                <p className="text-sm text-muted">Texte secondaire et aides des champs, 13 px.</p>
                <p className="text-xs text-subtle">Métadonnées · modifié il y a 5 minutes</p>
              </div>
              <p className="font-mono text-xs text-muted">content/pages/fr/accueil.json · a1b2c3d</p>
            </div>
          </Both>
        </Section>

        <Section id="buttons" title={t("design.sections.buttons")}>
          <Both>
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary">Enregistrer</Button>
                <Button>Secondaire</Button>
                <Button variant="outline">Contour</Button>
                <Button variant="ghost">Discret</Button>
                <Button variant="soft">Doux</Button>
                <Button variant="destructive">Supprimer</Button>
                <Button variant="link">Lien</Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary" size="lg">
                  <Plus /> Nouveau site
                </Button>
                <Button variant="primary" loading>
                  Enregistrer
                </Button>
                <Button size="sm">
                  <ArrowUpRight /> {t("common.viewSite")}
                </Button>
                <Button size="xs" variant="outline">
                  XS
                </Button>
                <Button disabled>Désactivé</Button>
                <Tooltip content="Plus d'actions" shortcut="⌘.">
                  <Button size="icon" variant="ghost" aria-label="Plus d'actions">
                    <MoreHorizontal />
                  </Button>
                </Tooltip>
                <Button variant="destructive-ghost" size="icon" aria-label="Supprimer">
                  <Trash2 />
                </Button>
              </div>
              <div className="flex items-center gap-1.5 text-sm text-muted">
                Palette <Kbd>⌘</Kbd>
                <Kbd>K</Kbd> · Enregistrer <Kbd>⌘</Kbd>
                <Kbd>S</Kbd> · Fermer <Kbd>Échap</Kbd>
              </div>
            </div>
          </Both>
        </Section>

        <Section id="inputs" title={t("design.sections.inputs")}>
          <Both>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="d-phone" label="Téléphone" description="Affiché dans l'en-tête et le pied de page.">
                <Input {...fieldAria("d-phone", { description: true })} defaultValue="+33 4 50 00 00 00" />
              </Field>
              <Field id="d-email" label="E-mail" required error="Adresse e-mail invalide.">
                <Input {...fieldAria("d-email", { error: "x" })} defaultValue="reservation@" />
              </Field>
              <Field id="d-search" label="Recherche">
                <Input id="d-search" leading={<Search />} placeholder={t("common.searchPlaceholder")} />
              </Field>
              <Field id="d-page" label="Page" readOnly>
                <Input id="d-page" readOnly value="Accueil" />
              </Field>
              <Field id="d-text" label="Texte" className="sm:col-span-2">
                <Textarea id="d-text" defaultValue="Un hôtel de 32 chambres au bord de l'eau, pensé pour ralentir." minRows={2} />
              </Field>
              <Field id="d-select" label="Catégorie">
                <Select defaultValue="suite">
                  <SelectTrigger id="d-select">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="classique">Chambre classique</SelectItem>
                    <SelectItem value="superieure">Chambre supérieure</SelectItem>
                    <SelectItem value="suite">Suite</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field id="d-date" label="Réouverture">
                <Input id="d-date" type="date" defaultValue="2026-04-01" />
              </Field>
              <Field id="d-color" label="Couleur">
                <ColorInput id="d-color" value={color} onChange={setColor} />
              </Field>
              <Field id="d-number" label="Nombre de chambres">
                <Input id="d-number" type="number" defaultValue={32} min={1} />
              </Field>
            </div>
          </Both>
        </Section>

        <Section id="choices" title={t("design.sections.choices")}>
          <Both>
            <div className="flex flex-wrap gap-10">
              <div className="space-y-3">
                <label className="flex items-center gap-2.5 text-sm">
                  <Switch defaultChecked /> Ouvert cette saison
                </label>
                <label className="flex items-center gap-2.5 text-sm">
                  <Switch /> Afficher le bandeau
                </label>
                <label className="flex items-center gap-2.5 text-sm">
                  <Switch disabled /> Désactivé
                </label>
              </div>
              <div className="space-y-3">
                <label className="flex items-center gap-2.5 text-sm">
                  <Checkbox defaultChecked /> Petit-déjeuner inclus
                </label>
                <label className="flex items-center gap-2.5 text-sm">
                  <Checkbox /> Animaux acceptés
                </label>
                <label className="flex items-center gap-2.5 text-sm">
                  <Checkbox checked="indeterminate" /> Sélection partielle
                </label>
              </div>
              <RadioGroup defaultValue="fr">
                {["fr", "en"].map((value) => (
                  <label key={value} className="flex items-center gap-2.5 text-sm">
                    <RadioGroupItem value={value} /> {value === "fr" ? "Français" : "English"}
                  </label>
                ))}
              </RadioGroup>
              <Tabs defaultValue="desktop">
                <TabsList>
                  <TabsTrigger value="desktop">Ordinateur</TabsTrigger>
                  <TabsTrigger value="mobile">Mobile</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
          </Both>
        </Section>

        <Section id="feedback" title={t("design.sections.feedback")}>
          <Both>
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge state="pending" />
                <StatusBadge state="success" url="https://example.com" />
                <StatusBadge state="failure" />
                <StatusBadge state="none" />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge>Neutre</Badge>
                <Badge variant="accent">Éditeur</Badge>
                <Badge variant="success">Actif</Badge>
                <Badge variant="warning">En attente</Badge>
                <Badge variant="danger">Retiré</Badge>
                <Badge variant="outline">FR</Badge>
              </div>
              <div className="flex items-center gap-3">
                <Spinner />
                <Progress value={62} className="max-w-48" label="Envoi" />
                <span className="text-xs text-muted tabular-nums">62 %</span>
              </div>
              <div className="space-y-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-24 w-full rounded-lg" />
              </div>
            </div>
          </Both>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => toast.success("Page enregistrée", { description: "Publication en cours sur Cloudflare Pages." })}>
              Toast succès
            </Button>
            <Button onClick={() => toast.error("Échec de l'enregistrement", { description: "Vérifiez votre connexion." })}>
              Toast erreur
            </Button>
            <Button
              onClick={() =>
                toast("Média supprimé", { action: { label: "Annuler", onClick: () => toast.info("Suppression annulée") } })
              }
            >
              Toast avec action
            </Button>
          </div>
        </Section>

        <Section id="overlays" title={t("design.sections.overlays")} description="Sur téléphone, les fenêtres deviennent des feuilles ancrées en bas de l'écran.">
          <div className="flex flex-wrap gap-2">
            <Dialog>
              <DialogTrigger asChild>
                <Button>Fenêtre</Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Inviter un membre</DialogTitle>
                  <DialogDescription>Un lien de connexion sera envoyé par e-mail.</DialogDescription>
                </DialogHeader>
                <DialogBody className="space-y-4 pb-4">
                  <Field id="dlg-email" label="Adresse e-mail">
                    <Input id="dlg-email" type="email" placeholder="prenom@hotel.fr" autoFocus />
                  </Field>
                </DialogBody>
                <DialogFooter>
                  <Button>Annuler</Button>
                  <Button variant="primary">Envoyer l&apos;invitation</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="destructive-ghost">Confirmation</Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogTitle>Retirer Claire Martin ?</AlertDialogTitle>
                <AlertDialogDescription>
                  Elle n&apos;aura plus accès au site Hôtel Démo. Vous pourrez l&apos;inviter à nouveau.
                </AlertDialogDescription>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
                  <AlertDialogAction variant="destructive">{t("common.remove")}</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button>
                  Menu <ChevronDown className="text-muted" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuLabel>Accueil</DropdownMenuLabel>
                <DropdownMenuItem>
                  <FileText /> Modifier <DropdownMenuShortcut>↵</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem>
                  <Copy /> Copier le chemin
                </DropdownMenuItem>
                <DropdownMenuItem>
                  <History /> Historique
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive">
                  <Trash2 /> Supprimer
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Popover>
              <PopoverTrigger asChild>
                <Button>Popover</Button>
              </PopoverTrigger>
              <PopoverContent className="space-y-2">
                <p className="text-sm font-medium">Lien</p>
                <Input placeholder="https://" />
                <div className="flex justify-end">
                  <Button size="sm" variant="primary">
                    Appliquer
                  </Button>
                </div>
              </PopoverContent>
            </Popover>
            <Sheet>
              <SheetTrigger asChild>
                <Button>Panneau latéral</Button>
              </SheetTrigger>
              <SheetContent>
                <SheetHeader>
                  <SheetTitle>logo-lac.webp</SheetTitle>
                  <SheetDescription>1 600 × 1 067 · 184 Ko</SheetDescription>
                </SheetHeader>
                <div className="p-5 text-sm text-muted">Fiche média.</div>
              </SheetContent>
            </Sheet>
          </div>
          <Both>
            <div className="overflow-hidden rounded-xl border border-border shadow-lg">
              <Command>
                <CommandInput placeholder="Rechercher une page, un média, un réglage…" />
                <CommandList>
                  <CommandEmpty>Aucun résultat.</CommandEmpty>
                  <CommandGroup heading="Pages">
                    <CommandItem>
                      <FileText /> Accueil <Badge variant="outline" className="ml-auto">FR</Badge>
                    </CommandItem>
                    <CommandItem>
                      <FileText /> Chambres & suites <Badge variant="outline" className="ml-auto">FR</Badge>
                    </CommandItem>
                  </CommandGroup>
                  <CommandGroup heading="Aller à">
                    <CommandItem>
                      <ImageIcon /> Médias
                    </CommandItem>
                    <CommandItem>
                      <Users /> Membres
                    </CommandItem>
                    <CommandItem>
                      <Settings /> Réglages
                    </CommandItem>
                  </CommandGroup>
                </CommandList>
              </Command>
            </div>
          </Both>
        </Section>

        <Section id="data" title={t("design.sections.data")}>
          <Both className="p-0 sm:p-0">
            <div className="pt-8">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Page</TableHead>
                    <TableHead className="max-md:hidden">Balise title</TableHead>
                    <TableHead>Modifié</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {SAMPLE_ROWS.map((row) => (
                    <TableRow key={row.page}>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{row.page}</span>
                          <Badge variant="outline">{row.locale}</Badge>
                        </div>
                      </TableCell>
                      <TableCell className="max-w-64 truncate text-muted max-md:hidden">{row.title}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2 whitespace-nowrap text-muted">
                          <Avatar name={row.by} size={20} />
                          <span className="text-xs">{formatRelative(row.at)}</span>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Both>
          <Both>
            <div className="grid gap-4 sm:grid-cols-2">
              <Card className="group transition-shadow duration-200 hover:shadow-md">
                <CardHeader className="flex-row items-center gap-3">
                  <span className="grid size-10 place-items-center rounded-lg bg-accent-soft font-display text-xl text-accent-text">H</span>
                  <div className="min-w-0">
                    <CardTitle>Hôtel Démo</CardTitle>
                    <CardDescription className="truncate">hotel-demo.fr</CardDescription>
                  </div>
                </CardHeader>
                <CardContent className="text-xs text-muted">Modifié {formatRelative(Date.now() - 36e5)} par Claire</CardContent>
                <CardFooter>
                  <StatusBadge state="success" />
                  <div className="ml-auto flex -space-x-1.5">
                    <Avatar name="Claire Martin" size={22} className="ring-2 ring-surface" />
                    <Avatar name="Lucas" size={22} className="ring-2 ring-surface" />
                  </div>
                </CardFooter>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>Logo</CardTitle>
                  <CardDescription>Monogramme et logotype.</CardDescription>
                </CardHeader>
                <CardContent className="flex items-center gap-4">
                  <LogoMark size={40} />
                  <Logo />
                </CardContent>
              </Card>
            </div>
          </Both>
        </Section>

        <Section id="editor" title={t("design.sections.editor")} description="Compteurs SEO, aperçus Google et réseaux sociaux, barre d'enregistrement.">
          <Both>
            <div className="space-y-5">
              <Field
                id="d-seo-title"
                label="Balise title"
                counter={{ value: seoTitle.length, min: 50, max: 60 }}
                description={t("fields.recommended", { min: 50, max: 60 })}
              >
                <Input {...fieldAria("d-seo-title", { description: true })} value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} />
              </Field>
              <Field
                id="d-seo-desc"
                label="Meta description"
                counter={{ value: seoDescription.length, min: 120, max: 160 }}
                description={t("fields.recommended", { min: 120, max: 160 })}
              >
                <Textarea
                  {...fieldAria("d-seo-desc", { description: true })}
                  value={seoDescription}
                  onChange={(e) => setSeoDescription(e.target.value)}
                  minRows={2}
                />
              </Field>
              <div className="rounded-lg border border-border bg-surface shadow-xs">
                <div className="flex items-center gap-0.5 border-b border-border p-1">
                  {[Bold, Italic, Link2, List].map((Icon, i) => (
                    <Button key={i} size="icon-sm" variant="ghost" aria-label="Outil">
                      <Icon />
                    </Button>
                  ))}
                </div>
                <div className="px-3 py-2.5 text-sm leading-relaxed">
                  Un hôtel <strong>au bord de l&apos;eau</strong>, pensé pour <em>ralentir</em>.
                </div>
              </div>
              <GooglePreview title={seoTitle} description={seoDescription} url="https://www.hotel-demo.fr/fr/chambres" siteName="Hôtel Démo" />
              <SocialPreview title={seoTitle} description={seoDescription} url="https://www.hotel-demo.fr" />
            </div>
          </Both>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted">État :</span>
            {(["clean", "dirty", "saving", "saved", "error"] as SaveState[]).map((s) => (
              <Button key={s} size="sm" variant={saveState === s ? "soft" : "ghost"} onClick={() => setSaveState(s)}>
                {s}
              </Button>
            ))}
          </div>
          <Both>
            <SaveBar
              state={saveState}
              changes={3}
              deployState={saveState === "saved" ? "pending" : "success"}
              onSave={() => setSaveState("saving")}
              onDiscard={() => setSaveState("clean")}
            />
          </Both>
          <Both>
            <Dropzone onFiles={(files) => toast.success(`${files.length} fichier(s) reçu(s)`)} title="Glissez vos images ici" hint="ou cliquez pour parcourir · JPG, PNG, WebP, SVG, PDF · 10 Mo max." />
          </Both>
        </Section>

        <Section id="empty" title={t("design.sections.empty")} description="Illustrations originales : elles suivent le thème et la couleur d'accent du site.">
          <Both>
            <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
              {(["sites", "content", "media", "history", "search", "members", "inbox", "done"] as IllustrationName[]).map((name) => (
                <div key={name} className="flex flex-col items-center gap-2">
                  <Illustration name={name} className="[&_svg]:w-28" />
                  <span className="font-mono text-[10px] text-subtle">{name}</span>
                </div>
              ))}
            </div>
          </Both>
          <Both>
            <EmptyState
              illustration="media"
              title="Aucun média"
              description="Déposez vos photos ici : elles seront optimisées automatiquement pour le web."
              action={
                <Button variant="primary">
                  <Plus /> Ajouter des médias
                </Button>
              }
            />
          </Both>
        </Section>

        <Section id="motion" title={t("design.sections.motion")} description="150 à 250 ms, courbe douce. Réordonnez la liste à la souris ou au clavier. Tout est désactivé si « réduire les animations » est actif.">
          <Both>
            <div className="grid gap-6 sm:grid-cols-2">
              <Reorder.Group axis="y" values={items} onReorder={setItems} className="space-y-1.5">
                {items.map((item, index) => (
                  <Reorder.Item
                    key={item}
                    value={item}
                    className="flex h-10 items-center gap-2 rounded-lg border border-border bg-surface px-2 text-sm shadow-xs"
                    whileDrag={{ scale: 1.02, boxShadow: "var(--elevation-md)" }}
                  >
                    <GripVertical className="size-4 cursor-grab text-subtle active:cursor-grabbing" />
                    <span className="flex-1">{item}</span>
                    <span className="font-mono text-[10px] text-subtle">{index + 1}</span>
                  </Reorder.Item>
                ))}
              </Reorder.Group>
              <Collapsible open={open} onOpenChange={setOpen} className="rounded-lg border border-border bg-surface shadow-xs">
                <CollapsibleTrigger className="flex h-11 w-full items-center gap-2 px-3 text-sm font-medium focus-ring" data-focus-ring>
                  SEO
                  <ChevronDown className={cn("ml-auto size-4 text-muted transition-transform duration-200", open && "rotate-180")} />
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="space-y-2 border-t border-border p-3 text-sm text-muted">
                    <p>Balise title, meta description et image de partage.</p>
                    <p>Section repliable animée en hauteur.</p>
                  </div>
                </CollapsibleContent>
              </Collapsible>
            </div>
          </Both>
        </Section>
      </main>
    </div>
  );
}
