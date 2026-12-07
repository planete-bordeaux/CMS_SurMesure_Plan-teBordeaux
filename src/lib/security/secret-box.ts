/**
 * Chiffrement des secrets stockés en base (AES-256-GCM, WebCrypto).
 *
 * v2 (actuel) : clé dérivée par HKDF-SHA-256 d'une clé DÉDIÉE (SECRET_BOX_KEY), distincte du secret des sessions
 *   (BETTER_AUTH_SECRET) — une fuite de l'un ne donne pas l'autre, et chaque clé peut tourner seule.
 * v1 (ancien) : clé dérivée de BETTER_AUTH_SECRET ; encore lisible pour migrer, jamais plus écrit.
 */

const encoder = new TextEncoder();

async function keyV2(secret: string) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: encoder.encode("triaina:secret-box"), info: encoder.encode("v2:aes-256-gcm") },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function keyV1(secret: string) {
  const material = await crypto.subtle.digest("SHA-256", encoder.encode(`triaina:secret-box:${secret}`));
  return crypto.subtle.importKey("raw", material, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function seal(plain: string, key: string): Promise<string> {
  if (!key) throw new Error("Clé de chiffrement manquante.");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await keyV2(key), encoder.encode(plain));
  return `v2.${Buffer.from(iv).toString("base64url")}.${Buffer.from(new Uint8Array(data)).toString("base64url")}`;
}

/** Déchiffre un secret v2 avec la clé dédiée. */
export async function open(sealed: string, key: string): Promise<string> {
  const [version, iv, data] = sealed.split(".");
  if (version !== "v2" || !iv || !data) throw new Error("Secret illisible.");
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: Buffer.from(iv, "base64url") }, await keyV2(key), Buffer.from(data, "base64url"));
  return new TextDecoder().decode(plain);
}

/**
 * Déchiffre un secret quel que soit son format : v2 avec la clé dédiée (ou, pendant une rotation, avec la clé
 * précédente SECRET_BOX_KEY_PREVIOUS), sinon v1 avec l'ancienne clé (secret des sessions). `legacy` indique qu'il faut
 * le re-sceller avec la clé actuelle.
 */
export async function openAny(sealed: string, keys: { key: string | null; previousKey?: string | null; legacyKey?: string }): Promise<{ plain: string; legacy: boolean }> {
  const [version, iv, data] = sealed.split(".");
  if (version === "v2") {
    if (!keys.key && !keys.previousKey) throw new Error("Secret chiffré avec SECRET_BOX_KEY, absente des variables.");
    if (keys.key) {
      try {
        return { plain: await open(sealed, keys.key), legacy: false };
      } catch (error) {
        if (!keys.previousKey) throw error;
      }
    }
    // Rotation de la clé : lisible avec l'ancienne, à re-sceller avec la nouvelle.
    return { plain: await open(sealed, keys.previousKey!), legacy: true };
  }
  if (version === "v1" && iv && data && keys.legacyKey) {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: Buffer.from(iv, "base64url") }, await keyV1(keys.legacyKey), Buffer.from(data, "base64url"));
    return { plain: new TextDecoder().decode(plain), legacy: true };
  }
  throw new Error("Secret illisible.");
}

/** Ancien format, conservé uniquement pour les tests de migration. */
export async function sealV1ForTests(plain: string, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await keyV1(secret), encoder.encode(plain));
  return `v1.${Buffer.from(iv).toString("base64url")}.${Buffer.from(new Uint8Array(data)).toString("base64url")}`;
}
