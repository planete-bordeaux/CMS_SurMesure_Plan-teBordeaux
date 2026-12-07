import "server-only";
import { createPrivateKey } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { appSecret } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { openAny, seal } from "@/lib/security/secret-box";

/**
 * Identifiants de la GitHub App : variables d'environnement si elles existent,
 * sinon ceux enregistrés (chiffrés) lors de la création de l'application depuis le CMS.
 */

export type GithubCredentials = { appId: string; slug: string | null; privateKey: string; owner?: string | null };

const KEY = "github_app";
let cache: { at: number; value: GithubCredentials | null } | null = null;

/** Les bibliothèques d'authentification exigent une clé PKCS#8. */
export function toPkcs8(pem: string): string {
  return createPrivateKey(pem).export({ type: "pkcs8", format: "pem" }).toString();
}

export async function githubCredentials(): Promise<GithubCredentials | null> {
  if (env.github.appId && env.github.privateKey) {
    return { appId: env.github.appId, slug: env.github.appSlug ?? null, privateKey: toPkcs8(env.github.privateKey) };
  }
  if (cache && Date.now() - cache.at < 30_000) return cache.value;
  let value: GithubCredentials | null = null;
  try {
    const [row] = await db.select().from(appSecret).where(eq(appSecret.key, KEY)).limit(1);
    if (row) {
      const { plain, legacy } = await openAny(row.value, { key: env.secretBoxKey, previousKey: env.secretBoxPreviousKey, legacyKey: env.authSecret });
      value = JSON.parse(plain) as GithubCredentials;
      // Ancien format (clé des sessions, ou clé précédente pendant une rotation) : re-scellé tout de suite avec la clé actuelle.
      if (legacy && env.secretBoxKey) {
        const resealed = await seal(plain, env.secretBoxKey);
        await db.update(appSecret).set({ value: resealed, updatedAt: new Date() }).where(eq(appSecret.key, KEY));
      }
    }
  } catch (error) {
    console.error("Identifiants GitHub illisibles", error);
  }
  cache = { at: Date.now(), value };
  return value;
}

export const SECRET_BOX_MISSING = "Réglage manquant sur le serveur : ajoutez la variable SECRET_BOX_KEY (32 caractères minimum) chez l'hébergeur, puis recommencez.";

/** Le CMS peut-il enregistrer de nouveaux secrets ? (non : SECRET_BOX_KEY absente, mode dégradé) */
export function canStoreSecrets() {
  return Boolean(env.secretBoxKey);
}

export async function saveGithubCredentials(credentials: GithubCredentials) {
  if (!env.secretBoxKey) throw new Error(SECRET_BOX_MISSING);
  const value = await seal(JSON.stringify({ ...credentials, privateKey: toPkcs8(credentials.privateKey) }), env.secretBoxKey);
  await db.insert(appSecret).values({ key: KEY, value }).onConflictDoUpdate({ target: appSecret.key, set: { value, updatedAt: new Date() } });
  cache = null;
}

export async function isGithubConfigured() {
  return (await githubCredentials()) !== null;
}
