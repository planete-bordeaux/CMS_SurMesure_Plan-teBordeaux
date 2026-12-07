import { NextResponse } from "next/server";
import { readDevMailbox } from "@/lib/auth/mailer";
import { env } from "@/lib/env";

/** Boîte aux lettres de développement (liens magiques). Désactivée en production. */
export async function GET(request: Request) {
  if (!env.devMailbox) return new NextResponse(null, { status: 404 });
  const to = new URL(request.url).searchParams.get("to")?.toLowerCase();
  const messages = (await readDevMailbox()).filter((m) => !to || m.to === to);
  return NextResponse.json(
    messages.map(({ to, subject, link, at }) => ({ to, subject, link, at })),
    { headers: { "cache-control": "no-store" } },
  );
}
