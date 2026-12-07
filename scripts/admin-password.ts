/**
 * Choisir son e-mail et son mot de passe (compte d'administration) : le mot de passe se tape ici, masqué, il n'est
 * jamais affiché ni enregistré en clair.
 *
 *   pnpm admin:password            écrit dans la base locale (.data/cms.db ou DATABASE_URL)
 *   pnpm admin:password --hash     affiche seulement ADMIN_EMAIL / ADMIN_NAME / ADMIN_PASSWORD_HASH à copier dans les
 *                                  variables de Railway (le mot de passe en clair ne quitte pas votre machine)
 */
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { hashPassword } from "better-auth/crypto";
import { createInterface } from "node:readline/promises";
import { ensureAdmin } from "../src/lib/auth/admin";
import { passwordProblem } from "../src/lib/auth/password-policy";
import { schema } from "../src/lib/db/schema";

const hashOnly = process.argv.includes("--hash");
const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });

/** Saisie masquée : rien ne s'affiche à l'écran. */
async function secret(question: string): Promise<string> {
  const output = rl as unknown as { _writeToOutput: (text: string) => void };
  const original = output._writeToOutput.bind(rl);
  process.stdout.write(question);
  output._writeToOutput = () => undefined;
  try {
    return await rl.question("");
  } finally {
    output._writeToOutput = original;
    process.stdout.write("\n");
  }
}

const emailAnswer = (await rl.question("Votre adresse e-mail de connexion : ")).trim().toLowerCase();
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailAnswer)) {
  console.error("Adresse e-mail invalide.");
  process.exit(1);
}
const name = (await rl.question("Votre nom [Lucas Lecoq] : ")).trim() || "Lucas Lecoq";

let password = "";
for (;;) {
  password = await secret("Choisissez un mot de passe (14 caractères minimum, masqué) : ");
  const problem = passwordProblem(password, { email: emailAnswer, name });
  if (problem) {
    console.error(`✗ ${problem}`);
    continue;
  }
  if ((await secret("Retapez-le pour confirmer : ")) !== password) {
    console.error("✗ Les deux saisies sont différentes.");
    continue;
  }
  break;
}
rl.close();

if (hashOnly) {
  console.info("\nÀ copier dans les variables du service Railway (rien d'autre à ajouter) :\n");
  console.info(`ADMIN_EMAIL=${emailAnswer}`);
  console.info(`ADMIN_NAME=${name}`);
  console.info(`ADMIN_PASSWORD_HASH=${await hashPassword(password)}`);
  console.info("\nPuis redéployez : le CMS est alors verrouillé sur cette adresse. Ne partagez jamais cette empreinte.\n");
} else {
  const db = drizzle(createClient({ url: process.env.DATABASE_URL ?? "file:.data/cms.db" }), { schema });
  const result = await ensureAdmin(db, { email: emailAnswer, name, password });
  console.info(`\n✓ Compte ${result.created ? "créé" : "mis à jour"} : ${emailAnswer} (propriétaire de l'agence). Lancez le CMS avec AUTH_MODE=password pour vous connecter.\n`);
}
process.exit(0);
