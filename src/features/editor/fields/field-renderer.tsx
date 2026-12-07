"use client";

import * as React from "react";
import type { Field as FieldDef } from "@/lib/config/schema";
import type { Path } from "@/lib/content/document";
import { BooleanField, ColorField, DateField, JsonField, NumberField, SelectField, TextField } from "./simple-fields";
import { RichTextField } from "./rich-text-field";
import { MediaField } from "./media-field";
import { useEditor } from "../editor-context";
import { ObjectField } from "./composite-fields";
import { LeafLayer, ListLayer } from "./layer-decor";

/** Choisit le composant d'un champ selon son type (15 types de la V0). */
function Renderer({ field, path, value }: { field: FieldDef; path: Path; value: unknown }) {
  const { layering } = useEditor();
  if (field.hidden) return null;
  // Une saison ne personnalise pas les champs en lecture seule (identifiant, adresse…).
  if (layering?.kind === "season" && field.readonly && !path.some((part) => typeof part === "number")) return null;
  // Objets et listes gèrent eux-mêmes l'édition en couches ; les champs simples sont enveloppés.
  if (field.type === "object") return <ObjectField field={field} path={path} value={value} />;
  if (field.type === "list") return <ListLayer field={field} path={path} value={value} />;
  return (
    <LeafLayer path={path}>
      <Leaf field={field} path={path} value={value} />
    </LeafLayer>
  );
}

function Leaf({ field, path, value }: { field: FieldDef; path: Path; value: unknown }) {
  switch (field.type) {
    case "string":
    case "text":
    case "url":
    case "email":
    case "seo_title":
    case "seo_description":
      return <TextField field={field} path={path} value={value} />;
    case "richtext":
      return <RichTextField field={field} path={path} value={value} />;
    case "number":
      return <NumberField field={field} path={path} value={value} />;
    case "boolean":
      return <BooleanField field={field} path={path} value={value} />;
    case "select":
      return <SelectField field={field} path={path} value={value} />;
    case "date":
      return <DateField field={field} path={path} value={value} />;
    case "color":
      return <ColorField field={field} path={path} value={value} />;
    case "json":
      return <JsonField field={field} path={path} value={value} />;
    case "image":
    case "file":
      return <MediaField field={field} path={path} value={value} />;
    default:
      return null;
  }
}

/** Mémoïsé : un champ ne se redessine que si sa valeur change. */
export const FieldRenderer = React.memo(Renderer, (a, b) => a.value === b.value && a.field === b.field && a.path.join(".") === b.path.join("."));
