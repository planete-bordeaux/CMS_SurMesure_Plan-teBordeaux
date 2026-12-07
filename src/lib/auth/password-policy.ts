/**
 * Règles du mot de passe du compte d'administration (un seul compte) : longueur d'abord, comme le recommandent
 * l'OWASP et la CNIL — une phrase de passe longue vaut mieux qu'un mot court « compliqué ».
 */

export const PASSWORD_MIN = 14;
export const PASSWORD_MAX = 128;

const COMMON = new Set(
  [
    "password", "motdepasse", "azerty", "azertyuiop", "qwerty", "qwertyuiop", "123456", "12345678", "123456789", "1234567890",
    "triaina", "triainacms", "administrateur", "admin", "bienvenue", "soleil", "doudou", "iloveyou", "letmein", "welcome",
  ].map((value) => value.toLowerCase()),
);

const squash = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Message d'erreur en français, ou null si le mot de passe est acceptable. */
export function passwordProblem(password: string, context: { email?: string; name?: string } = {}): string | null {
  if (password.length < PASSWORD_MIN) return `Au moins ${PASSWORD_MIN} caractères (une phrase de passe longue est idéale).`;
  if (password.length > PASSWORD_MAX) return `Au plus ${PASSWORD_MAX} caractères.`;
  if (/^(.)\1+$/.test(password)) return "Un seul caractère répété n'est pas un mot de passe.";
  const flat = squash(password);
  if (COMMON.has(flat)) return "Ce mot de passe est trop courant.";
  if (/^(0123456789|1234567890|abcdefghij|azertyuiopqs|qwertyuiopas)/.test(flat)) return "Évitez les suites de caractères évidentes.";
  const local = context.email ? squash(context.email.split("@")[0] ?? "") : "";
  if (local.length >= 4 && flat.includes(local)) return "Le mot de passe ne doit pas contenir votre adresse e-mail.";
  for (const part of (context.name ?? "").toLowerCase().split(/\s+/)) {
    if (squash(part).length >= 4 && flat === squash(part)) return "Le mot de passe ne doit pas être votre nom.";
  }
  // Au moins deux sortes de caractères (sauf phrase de passe de 20 caractères ou plus).
  const kinds = [/[a-zà-ÿ]/, /[A-ZÀ-Ý]/, /\d/, /[^A-Za-zÀ-ÿ\d]/].filter((re) => re.test(password)).length;
  if (kinds < 2 && password.length < 20) return "Mélangez au moins deux sortes de caractères (lettres, chiffres, symboles) ou allongez la phrase.";
  return null;
}
