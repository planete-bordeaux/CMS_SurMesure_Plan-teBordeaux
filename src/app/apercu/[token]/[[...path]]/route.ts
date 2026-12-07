import { previewFailure, previewResponse } from "@/server/services/preview";

/**
 * Pages du site pour l'aperçu visuel (document isolé, jeton signé dans l'adresse).
 * Voir src/server/services/preview.ts.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  try {
    return await previewResponse(request, token);
  } catch {
    // Même en cas d'erreur inattendue, la réponse reste isolée (en-tête sandbox).
    return previewFailure();
  }
}
