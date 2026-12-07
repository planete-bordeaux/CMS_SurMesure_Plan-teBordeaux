import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { env } from "@/lib/env";

/**
 * Envoi des e-mails transactionnels.
 * - Production : API Brevo (https://developers.brevo.com/reference/sendtransacemail).
 * - Développement / tests : le lien s'affiche dans la console et le message est
 *   rangé dans une boîte locale (.data/mailbox.json), lisible par Playwright.
 */

export type Mail = { to: string; subject: string; html: string; text: string; link?: string };

const MAILBOX = process.env.TRIAINA_MAILBOX ?? join(process.cwd(), ".data", "mailbox.json");

function parseFrom(from: string) {
  const match = from.match(/^(.*)<(.+)>$/);
  return match ? { name: match[1]!.trim(), email: match[2]!.trim() } : { email: from.trim() };
}

async function storeInDevMailbox(mail: Mail) {
  let box: Array<Mail & { at: string }> = [];
  try {
    box = JSON.parse(await readFile(MAILBOX, "utf8"));
  } catch {}
  box.unshift({ ...mail, at: new Date().toISOString() });
  await mkdir(dirname(MAILBOX), { recursive: true });
  await writeFile(MAILBOX, JSON.stringify(box.slice(0, 50), null, 2));
}

export async function readDevMailbox(): Promise<Array<Mail & { at: string }>> {
  if (!env.devMailbox) return [];
  try {
    return JSON.parse(await readFile(MAILBOX, "utf8"));
  } catch {
    return [];
  }
}

export async function sendMail(mail: Mail): Promise<void> {
  if (env.devMailbox) {
    await storeInDevMailbox(mail);
    if (!env.isTest) console.info(`\n✉️  ${mail.subject} → ${mail.to}\n   ${mail.link ?? ""}\n`);
  }

  if (!env.brevoApiKey) {
    if (env.isProd && !env.devMailbox) throw new Error("BREVO_API_KEY manquante : impossible d'envoyer l'e-mail.");
    return;
  }

  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": env.brevoApiKey, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: parseFrom(env.mailFrom),
      to: [{ email: mail.to }],
      subject: mail.subject,
      htmlContent: mail.html,
      textContent: mail.text,
      tags: ["triaina-cms"],
    }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Brevo a refusé l'envoi (${response.status}) : ${detail.slice(0, 200)}`);
  }
}
