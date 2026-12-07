/**
 * Verrouillage du CMS au démarrage (mode « password ») : pose le compte d'administration unique et ferme les autres
 * sessions. Variables : ADMIN_EMAIL, ADMIN_NAME, ADMIN_PASSWORD_HASH (recommandé, voir `pnpm admin:password`) ou
 * ADMIN_PASSWORD. Sans mot de passe défini nulle part, le démarrage échoue plutôt que de laisser le CMS ouvert.
 */
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { ensureAdmin, lockDown } from "../src/lib/auth/admin";
import { passwordProblem } from "../src/lib/auth/password-policy";
import { schema } from "../src/lib/db/schema";

const env = process.env;
const email = env.ADMIN_EMAIL?.trim().toLowerCase();
if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
  console.error("\n✗ ADMIN_EMAIL est obligatoire (votre adresse de connexion) quand le CMS est verrouillé (AUTH_MODE=password).\n");
  process.exit(1);
}
const name = env.ADMIN_NAME?.trim() || "Lucas Lecoq";
const passwordHash = env.ADMIN_PASSWORD_HASH?.trim() || undefined;
const password = env.ADMIN_PASSWORD || undefined;
if (password) {
  const problem = passwordProblem(password, { email, name });
  if (problem) {
    console.error(`\n✗ ADMIN_PASSWORD refusé : ${problem}\n`);
    process.exit(1);
  }
}
if (passwordHash && !/^[0-9a-f]+:[0-9a-f]+$/i.test(passwordHash)) {
  console.error("\n✗ ADMIN_PASSWORD_HASH n'a pas le bon format (voir `pnpm admin:password --hash`).\n");
  process.exit(1);
}

const db = drizzle(createClient({ url: env.DATABASE_URL ?? "file:.data/cms.db" }), { schema });
try {
  const result = await ensureAdmin(db, { email, name, passwordHash, password });
  const allowed = (env.AUTH_ALLOWED_EMAILS ?? email).split(/[,\s;]+/).map((v) => v.trim().toLowerCase()).filter(Boolean);
  const locked = await lockDown(db, allowed);
  console.info(
    `✓ Accès verrouillé : ${email} (${result.created ? "compte créé" : "compte existant"}${result.passwordSet ? ", mot de passe appliqué" : ""}) · ${locked.sessionsClosed} autre(s) session(s) fermée(s) · ${locked.tokensRemoved} jeton(s) de lien supprimé(s)`,
  );
} catch (error) {
  console.error(`\n✗ ${(error as Error).message}\n  Ajoutez la variable ADMIN_PASSWORD (14 caractères minimum) dans Railway, puis redéployez.\n`);
  process.exit(1);
}
