/**
 * SHA d'un blob Git : sha1("blob <taille>\0" + contenu).
 * Identique à celui que calculent git et GitHub (WebCrypto : Node, navigateur, Workers).
 */
export async function gitBlobSha(bytes: Uint8Array): Promise<string> {
  const header = new TextEncoder().encode(`blob ${bytes.byteLength}\0`);
  const data = new Uint8Array(header.byteLength + bytes.byteLength);
  data.set(header, 0);
  data.set(bytes, header.byteLength);
  const digest = await crypto.subtle.digest("SHA-1", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
