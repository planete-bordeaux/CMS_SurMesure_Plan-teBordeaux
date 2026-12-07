import { slugify } from "@/lib/content/text";

/**
 * Nom de fichier sûr : « Photo Été 2024 (1).JPG » → « photo-ete-2024-1.jpg ».
 * Pas d'espace, pas d'accent, pas de point caché, extension en minuscules.
 */
export function sanitizeFilename(name: string, forcedExtension?: string): string {
  const clean = name.split(/[\\/]/).pop() ?? name;
  const match = clean.match(/^(.*?)(?:\.([a-z0-9]{1,5}))?$/i);
  const base = slugify(match?.[1] ?? clean).slice(0, 80) || "fichier";
  const ext = (forcedExtension ?? match?.[2] ?? "").toLowerCase().replace(/^jpeg$/, "jpg");
  return ext ? `${base}.${ext}` : base;
}

/** « lac.webp » déjà pris → « lac-2.webp », « lac-3.webp »… */
export function uniqueFilename(name: string, taken: Set<string>): string {
  if (!taken.has(name)) return name;
  const dot = name.lastIndexOf(".");
  const base = dot === -1 ? name : name.slice(0, dot);
  const ext = dot === -1 ? "" : name.slice(dot);
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}${ext}`;
    if (!taken.has(candidate)) return candidate;
  }
}
