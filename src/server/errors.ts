/**
 * Erreurs métier renvoyées aux écrans. Le message est affichable tel quel (français).
 */
export class AppError extends Error {
  constructor(
    message: string,
    public readonly code: "unauthorized" | "forbidden" | "not_found" | "invalid" | "conflict" | "unavailable" = "invalid",
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}

/** Accès refusé ou ressource inexistante : même réponse, pour ne rien révéler. */
export const notFound = (what = "Cette page") => new AppError(`${what} est introuvable ou vous n'y avez pas accès.`, "not_found");
export const forbidden = (message = "Vous n'avez pas les droits nécessaires pour cette action.") => new AppError(message, "forbidden");

export type ActionResult<T = undefined> =
  | ({ ok: true } & ([T] extends [undefined] ? { data?: undefined } : { data: T }))
  | { ok: false; error: string; code?: AppError["code"]; details?: unknown };

/** Transforme une exception en résultat d'action affichable (sans fuite d'informations internes). */
export function toActionError(error: unknown): { ok: false; error: string; code?: AppError["code"]; details?: unknown } {
  if (error instanceof AppError) return { ok: false, error: error.message, code: error.code, details: error.details };
  // Redirections Next (session expirée…) : on les laisse passer.
  if (error && typeof error === "object" && "digest" in error && String((error as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) {
    throw error;
  }
  if (error && typeof error === "object" && "name" in error && error.name === "ZodError") {
    const issues = (error as unknown as { issues?: Array<{ message?: string }> }).issues;
    return { ok: false, error: issues?.[0]?.message ?? "Données invalides.", code: "invalid" };
  }
  if (error && typeof error === "object" && "name" in error && error.name === "PathForbiddenError") {
    return { ok: false, error: "Ce fichier n'est pas modifiable depuis le CMS.", code: "forbidden" };
  }
  console.error(error);
  return { ok: false, error: "Une erreur inattendue est survenue. Réessayez dans un instant.", code: "unavailable" };
}
