import { z } from "zod";

// Messages génériques de zod en français (les messages métier sont écrits à la main).
z.config(z.locales.fr());

/**
 * Schéma de `triaina.config.yml`.
 *
 * Le fichier décrit ce qui est éditable dans le dépôt d'un site : collections,
 * fichiers uniques, champs et médias. Le CMS génère ses écrans à partir de ce schéma.
 * Les messages d'erreur sont en français ; parse.ts les enrichit (ligne, suggestion).
 */

export const FIELD_TYPES = [
  "string",
  "text",
  "richtext",
  "url",
  "email",
  "number",
  "boolean",
  "select",
  "date",
  "color",
  "image",
  "file",
  "list",
  "object",
  "seo_title",
  "seo_description",
  "json",
] as const;

export type FieldType = (typeof FIELD_TYPES)[number];

export const CONTENT_FORMATS = ["json", "yaml", "md"] as const;
export type ContentFormat = (typeof CONTENT_FORMATS)[number];

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const ENTRY_NAME = /^[a-z0-9][a-z0-9_-]*$/;
const LOCALE = /^[a-z]{2,3}(-[A-Z]{2})?$/;
const SEASON_ID = /^[a-z0-9][a-z0-9_-]*$/;
const HEX_COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

const identifier = z
  .string({ error: "Nom obligatoire (lettres, chiffres, _ ou -)." })
  .regex(IDENTIFIER, "Nom invalide : lettres, chiffres, « _ » ou « - », sans espace ni accent.");

function isValidRegex(pattern: string) {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

const whenValue = z.union([z.string(), z.number(), z.boolean()]);

/** Options communes à tous les types de champs. */
function baseField<T extends z.ZodRawShape>(shape: T, strict: boolean) {
  const common = {
    name: identifier,
    label: z.string().min(1).optional(),
    description: z.string().optional(),
    required: z.boolean().optional(),
    readonly: z.boolean().optional(),
    hidden: z.boolean().optional(),
    default: z.unknown().optional(),
    placeholder: z.string().optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    pattern: z
      .string()
      .refine(isValidRegex, "Expression régulière invalide.")
      .optional(),
    // Champ affiché seulement si un champ voisin a l'une des valeurs (ex. when: { type: [titre, texte] }).
    when: z
      .record(z.string(), z.union([whenValue, z.array(whenValue).min(1)]), { error: "« when » : { champ: valeur } ou { champ: [valeurs] }." })
      .optional(),
    ...shape,
  };
  return strict ? z.strictObject(common) : z.object(common);
}

const selectOption = z.union([
  z.string(),
  z.number(),
  // color : pastille affichée pour l'option (palette de la charte : fond, couleur du texte…).
  z.object({ value: z.union([z.string(), z.number()]), label: z.string(), color: z.string().regex(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i, "« color » : couleur #rrggbb.").optional() }),
]);

/**
 * Construit le schéma des champs (récursif : list et object contiennent des champs).
 * `strict` signale les clés inconnues ; parse.ts les transforme en avertissements.
 */
export function makeFieldSchema(strict: boolean) {
  const scalar = (type: FieldType, extra: z.ZodRawShape = {}) =>
    baseField({ type: z.literal(type), ...extra }, strict);

  // Champ lien : peut recevoir un fichier téléversé (menu PDF, brochure…) à la place d'une adresse.
  const linkExtra = { upload: z.boolean().optional(), accept: z.array(z.string()).optional() };

  const fieldSchema: z.ZodType<RawField> = z.lazy(() =>
    z.discriminatedUnion("type", [
      scalar("string", linkExtra),
      scalar("text", { rows: z.number().int().min(1).max(40).optional() }),
      scalar("richtext", {
        inline: z.boolean().optional(),
        format: z.enum(["html", "markdown"]).optional(),
      }),
      scalar("url", linkExtra),
      scalar("email"),
      scalar("number", { step: z.number().positive().optional(), unit: z.string().max(8).optional(), slider: z.boolean().optional() }),
      scalar("boolean"),
      scalar("select", {
        options: z
          .array(selectOption, { error: "La liste « options » est obligatoire pour un champ select." })
          .min(1, "Ajoutez au moins une option."),
      }),
      scalar("date"),
      scalar("color"),
      scalar("image", { accept: z.array(z.string()).optional(), dir: z.string().optional() }),
      scalar("file", { accept: z.array(z.string()).optional(), dir: z.string().optional() }),
      scalar("seo_title"),
      scalar("seo_description"),
      scalar("json", { rows: z.number().int().min(2).max(60).optional() }),
      baseField(
        {
          type: z.literal("object"),
          collapsed: z.boolean().optional(),
          fields: z
            .array(fieldSchema, { error: "Un champ « object » doit avoir une liste « fields »." })
            .min(1, "Ajoutez au moins un champ."),
        },
        strict,
      ),
      baseField(
        {
          type: z.literal("list"),
          summary: z.string().optional(),
          collapsed: z.boolean().optional(),
          // L'élément d'une liste est un champ sans « name » : on lui en donne un.
          item: z.preprocess(
            (value) =>
              value && typeof value === "object" && !Array.isArray(value) ? { name: "item", ...value } : value,
            fieldSchema,
          ),
        },
        strict,
      ),
    ]),
  ) as z.ZodType<RawField>;

  return fieldSchema;
}

export function makeConfigSchema(strict: boolean) {
  const obj = <T extends z.ZodRawShape>(shape: T) => (strict ? z.strictObject(shape) : z.object(shape));
  const field = makeFieldSchema(strict);

  // Adresse principale d'une page saisonnière : habillée par la saison en cours, ou neutre (contenu commun seul).
  const mainPage = z.enum(["season", "neutral"], { error: "« main_page » doit valoir season (saison en cours) ou neutral (contenu commun)." });

  const view = obj({
    columns: z.array(z.string()).optional(),
    sort: z.string().optional(),
    order: z.enum(["asc", "desc"]).optional(),
  });

  // Bouton « Mettre en avant » : une carte qui résume le document, ajoutée à une liste d'un autre fichier.
  const template = z.union([z.string(), z.array(z.string()).min(1)], { error: "Modèle : un texte ou une liste de textes (solutions de repli)." });
  const promote = obj({
    label: z.string({ error: "« label » : la destination, avec son article (ex. « l'accueil »)." }).min(1),
    file: z.string({ error: "« file » : le chemin du fichier où ajouter la carte (ex. site/contenu/pages/{locale}/accueil.json)." }).min(1),
    list: z.string({ error: "« list » : le chemin de la liste dans ce fichier (ex. actualites.faces)." }).min(1),
    match: z.string({ error: "« match » : le champ de la carte qui identifie le document (ex. lien)." }).min(1),
    position: z.enum(["start", "end"], { error: "« position » doit valoir start ou end." }).optional(),
    max: z.number().int().min(1).optional(),
    locales: z.array(z.string()).min(1).optional(),
    item: z.record(z.string(), template, { error: "« item » : les champs de la carte et leur modèle ({titre}, {art.corps.*.image}…)." }),
  });

  const entry = obj({
    name: z
      .string({ error: "Chaque entrée de « content » doit avoir un « name »." })
      .regex(ENTRY_NAME, "Nom invalide : minuscules, chiffres, « _ » ou « - »."),
    label: z.string().min(1).optional(),
    description: z.string().optional(),
    type: z.enum(["collection", "file"], { error: "« type » doit valoir « collection » ou « file »." }),
    path: z.string({ error: "Le chemin « path » est obligatoire." }).min(1),
    format: z.enum(CONTENT_FORMATS, { error: "« format » doit valoir json, yaml ou md." }).optional(),
    label_field: z.string().optional(),
    create: z.boolean().optional(),
    delete: z.boolean().optional(),
    view: view.optional(),
    // Adresse de la page sur le site, pour l'aperçu visuel (« {url} », « /{locale}/{slug} »), ou false.
    preview: z.union([z.string().min(1), z.literal(false)], { error: "« preview » doit être un chemin (ex. /{locale}/{slug}) ou false." }).optional(),
    // Regroupement dans la navigation (« Guide », ou deux niveaux « Français / Guide »).
    group: z.string().trim().min(1, "Le groupe est vide.").max(80).optional(),
    // Contenu à variantes saisonnières (exige le bloc racine « seasons »).
    seasonal: z.boolean({ error: "« seasonal » doit valoir true ou false." }).optional(),
    // Ce que montre l'adresse principale de ce contenu (remplace seasons.main_page).
    main_page: mainPage.optional(),
    promote: z.array(promote).optional(),
    fields: z.array(field, { error: "La liste « fields » est obligatoire." }).min(1, "Ajoutez au moins un champ."),
  });

  const preview = obj({
    dir: z.string().min(1).optional(),
    url: z.url({ error: "preview.url doit être une adresse complète (https://…)." }).optional(),
  });

  const seasons = obj({
    file: z.string().min(1).optional(),
    timezone: z.string().min(1).optional(),
    list: z
      .array(
        obj({
          id: z
            .string({ error: "Chaque saison doit avoir un « id »." })
            .regex(SEASON_ID, "Identifiant de saison invalide : minuscules, chiffres, « - » ou « _ »."),
          label: z.string({ error: "Chaque saison doit avoir un « label »." }).min(1, "Le libellé de la saison est vide."),
          color: z.string().regex(HEX_COLOR, "Couleur invalide (format #RRGGBB).").optional(),
        }),
        { error: "La liste « seasons.list » est obligatoire." },
      )
      .min(2, "Déclarez au moins 2 saisons."),
    preview: z.string().min(1).optional(),
    seo: z.boolean().optional(),
    // Adresse d'une version saisonnière « indépendante » : {season} et {url} (adresse de la page, ex. /fr/).
    independent_path: z.string().startsWith("/", "independent_path doit commencer par « / » (ex. /{season}{url}).").optional(),
    main_page: mainPage.optional(),
  });

  return obj({
    site: obj({
      name: z.string({ error: "Le nom du site (site.name) est obligatoire." }).min(1),
      url: z.url({ error: "site.url doit être une adresse complète (https://…)." }).optional(),
      preview_url: z.url({ error: "site.preview_url doit être une adresse complète (https://…)." }).optional(),
      locales: z
        .array(z.string().regex(LOCALE, "Code de langue invalide (ex. fr, en, fr-CA)."))
        .min(1, "Indiquez au moins une langue.")
        .optional(),
      default_locale: z.string().optional(),
      // Un champ traduit vide affiche la langue par défaut (le site fait de même côté serveur).
      locale_fallback: z.boolean({ error: "« locale_fallback » doit valoir true ou false." }).optional(),
    }, ),
    media: obj({
      dir: z.string({ error: "Le dossier des médias (media.dir) est obligatoire." }).min(1),
      public_path: z
        .string({ error: "media.public_path est obligatoire (ex. /assets/medias)." })
        .startsWith("/", "media.public_path doit commencer par « / »."),
      max_size_mb: z.number().positive().max(50, "10 Mo recommandés, 50 Mo maximum.").optional(),
      accept: z.array(z.string()).optional(),
    }).optional(),
    preview: preview.optional(),
    seasons: seasons.optional(),
    content: z.array(entry, { error: "La liste « content » est obligatoire." }).min(1, "Déclarez au moins un contenu."),
  });
}

// Types bruts (tels qu'écrits dans le YAML), puis normalisés (valeurs par défaut appliquées).

type RawBase = {
  name: string;
  label?: string;
  description?: string;
  required?: boolean;
  readonly?: boolean;
  hidden?: boolean;
  default?: unknown;
  placeholder?: string;
  min?: number;
  max?: number;
  pattern?: string;
  when?: Record<string, string | number | boolean | Array<string | number | boolean>>;
};

export type RawField = RawBase &
  (
    | { type: "string" | "url"; upload?: boolean; accept?: string[] }
    | { type: "email" | "boolean" | "date" | "color" | "seo_title" | "seo_description" }
    | { type: "text" | "json"; rows?: number }
    | { type: "richtext"; inline?: boolean; format?: "html" | "markdown" }
    | { type: "number"; step?: number; unit?: string; slider?: boolean }
    | { type: "select"; options: Array<string | number | { value: string | number; label: string; color?: string }> }
    | { type: "image" | "file"; accept?: string[]; dir?: string }
    | { type: "object"; collapsed?: boolean; fields: RawField[] }
    | { type: "list"; summary?: string; collapsed?: boolean; item: RawItem }
  );

export type RawItem = RawField;

export type RawConfig = z.infer<ReturnType<typeof makeConfigSchema>>;

export type SelectOption = { value: string | number; label: string; color?: string };

type FieldCommon = {
  name: string;
  label: string;
  description?: string;
  required: boolean;
  readonly: boolean;
  hidden: boolean;
  default?: unknown;
  placeholder?: string;
  min?: number;
  max?: number;
  pattern?: string;
  /** Affiché (et exigé) seulement si les champs voisins nommés ont l'une des valeurs indiquées. */
  when?: Record<string, Array<string | number | boolean>>;
  /**
   * Champ « virtuel » d'une couche saisonnière (voir lib/seasons/fields.ts), jamais déclaré en config :
   * `sparse` = seules les clés présentes existent (un champ vide hérite du commun) ;
   * `virtual` = rôle particulier (objet-saison, masquage, page indépendante).
   */
  sparse?: boolean;
  virtual?: "layer" | "hidden" | "hiddenFields" | "independent";
};

export type Field = FieldCommon &
  (
    /** upload : propose de téléverser un fichier comme valeur (par défaut : champs url et champs nommés lien/link/href/url, hors texte/libellé du lien). */
    | { type: "string" | "url"; upload?: boolean; accept?: string[] }
    | { type: "email" | "boolean" | "date" | "color" | "seo_title" | "seo_description" }
    | { type: "text" | "json"; rows?: number }
    | { type: "richtext"; inline?: boolean; format: "html" | "markdown" }
    | { type: "number"; step?: number; unit?: string; slider?: boolean }
    | { type: "select"; options: SelectOption[] }
    | { type: "image" | "file"; accept?: string[]; dir?: string }
    | { type: "object"; collapsed: boolean; fields: Field[] }
    | { type: "list"; summary?: string; collapsed: boolean; item: Field }
  );

export type ObjectField = Extract<Field, { type: "object" }>;
export type ListField = Extract<Field, { type: "list" }>;

export type ContentEntry = {
  name: string;
  label: string;
  description?: string;
  type: "collection" | "file";
  path: string;
  format: ContentFormat;
  /** Vrai si le chemin contient {locale}. */
  localized: boolean;
  label_field?: string;
  create: boolean;
  delete: boolean;
  view: { columns: string[]; sort?: string; order: "asc" | "desc" };
  /** Chemin de la page sur le site pour l'aperçu visuel (gabarit : {champ}, {locale}, {slug}). */
  preview?: string;
  /** Groupe d'affichage dans la navigation et le tableau de bord (« Guide », « Français / Guide »). */
  group?: string;
  /** Contenu à variantes saisonnières. */
  seasonal: boolean;
  /** Adresse principale : saison en cours ou contenu commun (absent : réglage du bloc seasons). */
  mainPage?: "season" | "neutral";
  /** Boutons « Mettre en avant » (voir lib/content/promote.ts). */
  promote?: Promotion[];
  fields: Field[];
};

export type Promotion = {
  /** Destination, avec son article : « l'accueil » → « Ajouter à l'accueil ». */
  label: string;
  /** Fichier où ajouter la carte ({locale} = langue du document). */
  file: string;
  /** Chemin pointé de la liste dans ce fichier. */
  list: string;
  /** Champ de la carte qui identifie le document (une seule carte par document). */
  match: string;
  position: "start" | "end";
  /** Nombre d'éléments gardés (les plus anciens sortent). */
  max?: number;
  /** Langues des documents concernés (absent : toutes). */
  locales?: string[];
  /** Champs de la carte : modèles, avec solutions de repli. */
  item: Record<string, string[]>;
};

export type SeasonDef = { id: string; label: string; color: string };

export type SeasonsConfig = {
  /** Fichier calendrier dans le dépôt. */
  file: string;
  timezone: string;
  list: SeasonDef[];
  /** Adresse d'aperçu d'une saison ({url}, {season}, {locale}). */
  preview?: string;
  /** Le site publie des URLs par saison (option « page indépendante »). */
  seo: boolean;
  /** Adresse d'une version saisonnière : {season} et {url} (défaut « /{season}{url} »). */
  independentPath: string;
  /** Ce qu'affiche l'adresse principale des pages saisonnières (défaut « season » : la saison en cours). */
  mainPage: "season" | "neutral";
};

export type SiteConfig = {
  site: {
    name: string;
    url?: string;
    preview_url?: string;
    locales: string[];
    default_locale?: string;
    /** Le site affiche la langue par défaut à la place d'un champ traduit vide. */
    locale_fallback: boolean;
  };
  media?: {
    dir: string;
    public_path: string;
    max_size_mb: number;
    accept: string[];
  };
  /**
   * Aperçu visuel : d'où viennent les pages du site.
   * - dir : dossier du site généré, versionné dans le dépôt (ex. « site ») ;
   * - url : site déployé à afficher (sinon l'adresse de prévisualisation du site).
   */
  preview?: { dir?: string; url?: string };
  /** Module « Saisons » : présent seulement si le site le déclare. */
  seasons?: SeasonsConfig;
  content: ContentEntry[];
};

export const DEFAULT_MEDIA_ACCEPT = ["jpg", "jpeg", "png", "webp", "gif", "avif", "svg", "pdf"];
export const CONFIG_FILENAME = "triaina.config.yml";
