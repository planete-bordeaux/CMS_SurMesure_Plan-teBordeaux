import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getActor } from "@/server/session";
import { AppError } from "@/server/errors";
import { env } from "@/lib/env";
import { prepareTurn, runTurn } from "@/server/services/assistant";

/**
 * Fenêtre Claude du CMS : une réponse en flux, une ligne JSON par évènement (texte, proposition, avis, fin).
 * Vérifications avant le flux (origine de la requête, session, droits, plafonds) : elles répondent en JSON simple.
 */
export async function POST(request: Request, { params }: { params: Promise<{ site: string }> }) {
  // Requête qui engage une dépense : seulement depuis le CMS lui-même.
  if (request.headers.get("origin") !== new URL(env.appUrl).origin) return NextResponse.json({ error: "Requête refusée." }, { status: 403 });
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "Non connecté." }, { status: 401 });
  const { site } = await params;
  let turn;
  try {
    turn = await prepareTurn(actor, site, await request.json());
  } catch (error) {
    if (error instanceof AppError) {
      const status = error.code === "not_found" ? 404 : error.code === "forbidden" ? 429 : error.code === "unavailable" ? 503 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }
    if (error instanceof ZodError || error instanceof SyntaxError) return NextResponse.json({ error: "Demande invalide." }, { status: 400 });
    throw error;
  }

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: unknown) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      try {
        for await (const event of runTurn(turn)) send(event);
      } catch (error) {
        console.error("Assistant : réponse impossible", error);
        send({ type: "notice", message: "Claude ne répond pas pour le moment. Réessayez dans un instant." });
        send({ type: "done" });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(body, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" } });
}
