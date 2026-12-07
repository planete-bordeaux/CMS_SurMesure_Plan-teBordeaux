import { NextResponse } from "next/server";

/**
 * État du service (contrôle de santé Railway et diagnostic à distance) : seulement la présence
 * des réglages indispensables, jamais leur valeur. Toujours accessible, même en pré-production.
 */
export const dynamic = "force-dynamic";

export function GET() {
  // CMS verrouillé : réponse minimale (le contrôle de santé de l'hébergeur n'a besoin que de « ok »).
  if (process.env.AUTH_MODE !== "link" && process.env.NODE_ENV === "production") return NextResponse.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  const missing = ["APP_URL", "BETTER_AUTH_SECRET", "DATABASE_URL"].filter((name) => !process.env[name]);
  const preprod = Boolean(process.env.PREPROD_PASSWORD?.trim());
  return NextResponse.json(
    { ok: missing.length === 0, missing, preprod, mail: Boolean(process.env.BREVO_API_KEY) || preprod },
    { headers: { "cache-control": "no-store" } },
  );
}
