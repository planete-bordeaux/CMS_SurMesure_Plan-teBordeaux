import { isShown } from "@/lib/config/when";
import { z } from "zod";
import type { Field } from "@/lib/config/schema";
import { t, type MessageKey } from "@/lib/i18n";
import { ORIGIN, KEY } from "./values";
import { visibleLength } from "./text";

/**
 * Schéma zod des valeurs d'un document, construit à partir des champs.
 * Utilisé côté client (validation en direct) et côté serveur (avant écriture).
 */

const DATE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;
const COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Liens acceptés : absolus http(s), mailto, tel, chemins internes et ancres. */
export function isSafeUrl(value: string): boolean {
  if (/^(\/(?!\/)|#|\?)/.test(value)) return true;
  if (/^(mailto|tel):/i.test(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function blank(value: unknown) {
  return value === undefined || value === null || value === "";
}

function withRequired<T extends z.ZodType>(schema: T, field: Field) {
  return schema.superRefine((value, ctx) => {
    if (field.required && blank(value)) ctx.addIssue({ code: "custom", message: t("fields.requiredError") });
  });
}

function textSchema(field: Field, html = false) {
  return withRequired(
    z
      .string()
      .nullable()
      .optional()
      .superRefine((value, ctx) => {
        if (blank(value)) return;
        const length = visibleLength(value!, html);
        // Pour les champs SEO, min/max sont des recommandations (compteur), pas des erreurs.
        if (field.type !== "seo_title" && field.type !== "seo_description") {
          if (field.min !== undefined && length < field.min) ctx.addIssue({ code: "custom", message: t("fields.minLength", { min: field.min }) });
          if (field.max !== undefined && length > field.max) ctx.addIssue({ code: "custom", message: t("fields.maxLength", { max: field.max }) });
        }
        if (field.pattern && !new RegExp(field.pattern).test(value!)) {
          ctx.addIssue({ code: "custom", message: t("fields.invalidPattern") });
        }
      }),
    field,
  );
}

/** Problème d'un texte JSON (null si c'est un objet ou un tableau valide). */
export function jsonProblem(text: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return error instanceof Error ? error.message.replace(/^JSON\.parse: /, "").slice(0, 160) : "JSON illisible";
  }
  return parsed !== null && typeof parsed === "object" ? null : "un objet { … } ou un tableau [ … ] est attendu";
}

export function fieldSchema(field: Field): z.ZodType {
  switch (field.type) {
    case "string":
    case "text":
    case "seo_title":
    case "seo_description":
      return textSchema(field);
    case "richtext":
      return textSchema(field, field.format === "html");
    case "email":
      return withRequired(
        z.string().nullable().optional().refine((v) => blank(v) || EMAIL.test(v!), t("fields.invalidEmail")),
        field,
      );
    case "url":
      return withRequired(
        z.string().nullable().optional().refine((v) => blank(v) || isSafeUrl(v!), t("fields.invalidUrl")),
        field,
      );
    case "image":
    case "file":
      return withRequired(
        z.string().nullable().optional().refine((v) => blank(v) || isSafeUrl(v!), t("fields.invalidUrl")),
        field,
      );
    case "number":
      return withRequired(
        z
          .number({ error: t("fields.invalidNumber") })
          .nullable()
          .optional()
          .superRefine((value, ctx) => {
            if (value === null || value === undefined) return;
            if (!Number.isFinite(value)) ctx.addIssue({ code: "custom", message: t("fields.invalidNumber") });
            if (field.min !== undefined && value < field.min) ctx.addIssue({ code: "custom", message: t("fields.minValue", { min: field.min }) });
            if (field.max !== undefined && value > field.max) ctx.addIssue({ code: "custom", message: t("fields.maxValue", { max: field.max }) });
          }),
        field,
      );
    case "boolean":
      return z.boolean().nullable().optional();
    case "select": {
      const values = field.options.map((o) => o.value);
      return withRequired(
        z
          .union([z.string(), z.number()])
          .nullable()
          .optional()
          .refine((v) => blank(v) || values.includes(v as string | number), t("fields.selectPlaceholder")),
        field,
      );
    }
    case "date":
      return withRequired(
        z.string().nullable().optional().refine((v) => blank(v) || DATE.test(v!), t("fields.invalidDate")),
        field,
      );
    case "color":
      return withRequired(
        z.string().nullable().optional().refine((v) => blank(v) || COLOR.test(v!), t("fields.invalidColor")),
        field,
      );
    case "json":
      // Valeur = texte contenant un objet ou un tableau JSON (ex. données structurées schema.org).
      return withRequired(
        z
          .string()
          .nullable()
          .optional()
          .superRefine((v, ctx) => {
            const problem = blank(v) ? null : jsonProblem(v!);
            if (problem) ctx.addIssue({ code: "custom", message: t("fields.invalidJson", { detail: problem }) });
          }),
        field,
      );
    case "object":
      return objectSchema(field.fields);
    case "list":
      return z
        .array(field.item.type === "object" ? objectSchema(field.item.fields, true) : fieldSchema(field.item))
        .superRefine((items, ctx) => {
          if (field.required && items.length === 0) ctx.addIssue({ code: "custom", message: t("fields.requiredError") });
          if (field.min !== undefined && items.length < field.min) ctx.addIssue({ code: "custom", message: t("fields.minItems", { min: field.min }) });
          if (field.max !== undefined && items.length > field.max) ctx.addIssue({ code: "custom", message: t("fields.maxItems", { max: field.max }) });
        });
  }
}

/** Objet de valeurs : champs connus + clés internes des éléments de liste. */
export function objectSchema(fields: Field[], listItem = false): z.ZodType {
  const shape: Record<string, z.ZodType> = {};
  // Les champs en lecture seule ou masqués ne sont pas validés : ils ne sont jamais écrits.
  for (const field of fields) {
    // Couche saisonnière : les champs absents héritent du commun (jamais obligatoires).
    // Champ conditionnel (`when`) : obligatoire seulement s'il est affiché (contrôle sur l'objet, plus bas).
    const schema = field.readonly || field.hidden ? z.unknown() : fieldSchema(field.when && field.required ? { ...field, required: false } : field);
    shape[field.name] = field.sparse ? schema.optional() : schema;
  }
  if (listItem) {
    shape[ORIGIN] = z.number().int().nonnegative().optional();
    shape[KEY] = z.string().optional();
  }
  const conditional = fields.filter((field) => field.when && field.required && !field.readonly && !field.hidden && !field.sparse);
  if (!conditional.length) return z.object(shape);
  return z.object(shape).superRefine((data, ctx) => {
    for (const field of conditional) {
      if (isShown(field, data) && blank((data as Record<string, unknown>)[field.name])) {
        ctx.addIssue({ code: "custom", path: [field.name], message: t("fields.requiredError") });
      }
    }
  });
}

export type ValidationErrors = Record<string, string>;

const EXPECTED: Record<string, MessageKey> = {
  array: "fields.expected.list",
  object: "fields.expected.object",
  string: "fields.expected.text",
  number: "fields.expected.number",
  boolean: "fields.expected.boolean",
};

/** Message lisible pour une valeur de mauvaise forme (au lieu de « Invalid input: expected array… »). */
function malformed(expected: string): string {
  const label = EXPECTED[expected];
  return t("fields.malformedError", { expected: label ? t(label) : expected });
}

/** Valide des valeurs ; renvoie les erreurs indexées par chemin « seo.title » / « textes.2.texte ». */
export function validateValues(values: unknown, fields: Field[]): { ok: true } | { ok: false; errors: ValidationErrors } {
  const result = objectSchema(fields).safeParse(values);
  if (result.success) return { ok: true };
  const errors: ValidationErrors = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join(".");
    errors[key] ??= issue.code === "invalid_type" ? malformed(issue.expected) : issue.message;
  }
  return { ok: false, errors };
}
