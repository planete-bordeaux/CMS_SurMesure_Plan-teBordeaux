import type { Field, SeasonsConfig } from "@/lib/config/schema";
import { MARKDOWN_BODY } from "@/lib/content/document";
import { t } from "@/lib/i18n";

/**
 * Champs « virtuels » des couches saisonnières, déduits du schéma commun : la config ne répète
 * jamais les champs par saison. Chaque saison devient un objet éparse (voir values.ts) qui
 * reprend tous les champs, sans obligation (un champ vide hérite), plus quelques clés réservées :
 * - `hidden` / `hiddenFields` sur chaque objet : masquer l'objet, ou certains de ses champs ;
 * - `seo` (title, description) et `independent` à la racine de la saison.
 * Ces champs alimentent la projection, l'écriture, la validation, la fusion à trois versions
 * et l'historique (« Été › En-tête › Photo ») avec le même code que les champs communs.
 */

const flags = { required: false, readonly: false, hidden: false, sparse: true } as const;

function hiddenFlag(): Field {
  return { ...flags, name: "hidden", label: t("seasons.hiddenLabel"), type: "boolean", virtual: "hidden" };
}

function hiddenFieldsList(): Field {
  return {
    ...flags,
    name: "hiddenFields",
    label: t("seasons.hiddenFieldsLabel"),
    type: "list",
    collapsed: true,
    virtual: "hiddenFields",
    item: { ...flags, name: "item", label: t("seasons.hiddenFieldsItem"), type: "string" },
  };
}

/** Copie éparse d'un champ. `masking` : ajoute les clés de masquage aux objets (hors éléments de liste). */
function sparseCopy(field: Field, masking: boolean): Field {
  const base = { ...field, required: false, sparse: true };
  if (field.type === "object") {
    const children = field.fields.filter((f) => f.name !== MARKDOWN_BODY).map((f) => sparseCopy(f, masking));
    return { ...base, type: "object", collapsed: field.collapsed, fields: masking ? [...children, hiddenFlag(), hiddenFieldsList()] : children };
  }
  if (field.type === "list") return { ...base, type: "list", collapsed: field.collapsed, summary: field.summary, item: sparseCopy(field.item, false) };
  return base as Field;
}

export type LayerField = Extract<Field, { type: "object" }>;

/** Champ-objet d'une saison : tout le schéma commun, éparse. */
export function seasonLayerField(fields: Field[], season: { id: string; label: string }, seasons: SeasonsConfig): LayerField {
  const children = fields.filter((f) => f.name !== MARKDOWN_BODY).map((f) => sparseCopy(f, true));
  const extra: Field[] = [];
  if (!fields.some((f) => f.name === "seo")) {
    extra.push({
      ...flags,
      name: "seo",
      label: t("seasons.seoTitle"),
      type: "object",
      collapsed: false,
      fields: [
        { ...flags, name: "title", label: t("seasons.seoMetaTitle"), type: "seo_title" },
        { ...flags, name: "description", label: t("seasons.seoMetaDescription"), type: "seo_description" },
      ],
    });
  }
  if (seasons.seo) extra.push({ ...flags, name: "independent", label: t("seasons.independent"), type: "boolean", virtual: "independent" });
  return { ...flags, name: season.id, label: season.label, type: "object", collapsed: false, virtual: "layer", fields: [...children, ...extra] };
}

/** Champs communs + une couche par saison disponible pour le document. */
export function expandSeasonFields(fields: Field[], seasons: SeasonsConfig, ids?: string[]): Field[] {
  const list = ids ? seasons.list.filter((s) => ids.includes(s.id)) : seasons.list;
  return [...fields, ...list.map((season) => seasonLayerField(fields, season, seasons))];
}

/** Schéma du fichier calendrier (écran Saisons, historique lisible, conflits). */
export function calendarFields(seasons: SeasonsConfig): Field[] {
  const plain = { required: false, readonly: false, hidden: false } as const;
  const options = seasons.list.map((s) => ({ value: s.id, label: s.label }));
  return [
    { ...plain, name: "timezone", label: t("seasons.calendar.timezone"), type: "string" },
    {
      ...plain,
      name: "mode",
      label: t("seasons.calendar.mode"),
      type: "select",
      options: [
        { value: "auto", label: t("seasons.calendar.modeAuto") },
        { value: "forced", label: t("seasons.calendar.modeForced") },
      ],
    },
    {
      ...plain,
      name: "forced",
      label: t("seasons.calendar.forced"),
      type: "object",
      collapsed: false,
      fields: [
        { ...plain, name: "season", label: t("seasons.calendar.forcedSeason"), type: "select", options },
        { ...plain, name: "until", label: t("seasons.calendar.forcedUntil"), type: "date" },
      ],
    },
    { ...plain, name: "default", label: t("seasons.calendar.default"), type: "select", options },
    {
      ...plain,
      name: "periods",
      label: t("seasons.calendar.periods"),
      type: "list",
      collapsed: false,
      item: {
        ...plain,
        name: "period",
        label: t("seasons.calendar.period", { index: "" }).trim(),
        type: "object",
        collapsed: false,
        fields: [
          { ...plain, name: "season", label: t("seasons.calendar.season"), type: "select", options },
          { ...plain, name: "from", label: t("seasons.calendar.from"), type: "string" },
          { ...plain, name: "to", label: t("seasons.calendar.to"), type: "string" },
        ],
      },
    },
  ];
}
