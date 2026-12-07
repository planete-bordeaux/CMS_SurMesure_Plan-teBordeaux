/**
 * Modèles proposés pour la fenêtre Claude, choisis par l'agence site par site (Réglages du site). Sans choix, le
 * modèle par défaut du CMS (variable ASSISTANT_MODEL, Sonnet 5.5 sinon) s'applique.
 */
export const ASSISTANT_MODELS = [
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5", hint: "Rapide et économique : le bon choix au quotidien." },
  { id: "claude-opus-5-5", label: "Opus 5.5", hint: "Plus fin sur les demandes complexes (mise en page, réécritures longues) ; environ deux fois plus cher." },
] as const;

export type AssistantModelId = (typeof ASSISTANT_MODELS)[number]["id"];

export function isAssistantModel(value: unknown): value is AssistantModelId {
  return ASSISTANT_MODELS.some((model) => model.id === value);
}

/** Modèle utilisé pour un site : son choix s'il est connu, sinon le modèle par défaut du CMS. */
export function modelForSite(choice: string | null | undefined, fallback: string): string {
  return isAssistantModel(choice) ? choice : fallback;
}
