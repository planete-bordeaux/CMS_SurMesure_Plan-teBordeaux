import { lookup as dnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { isPrivateAddress } from "./ip";

/**
 * Requête sortante vers une adresse venue de l'extérieur (adresse d'aperçu d'un site), sans risque de joindre le
 * réseau interne :
 * 1. le nom est résolu UNE fois et chaque adresse obtenue est vérifiée (pas de réseau privé, boucle locale, etc.) ;
 * 2. la connexion se fait vers CETTE adresse (résolution figée) — le nom d'hôte, l'en-tête Host et la vérification du
 *    certificat TLS restent ceux de l'URL. Un DNS qui changerait entre la vérification et la connexion
 *    (« DNS rebinding ») ne peut donc plus rediriger la requête ;
 * 3. aucune redirection n'est suivie ici : l'appelant revalide chaque saut.
 */

export type ResolvedAddress = { address: string; family: number };
export type Resolver = (hostname: string) => Promise<ResolvedAddress[]>;

export type PinnedResponse = { status: number; headers: http.IncomingHttpHeaders; bytes: Uint8Array; address: string };

const BLOCKED_NAMES = /^(localhost|.*\.localhost|.*\.local|.*\.internal)$/i;

const systemResolver: Resolver = async (hostname) => dnsLookup(hostname, { all: true, verbatim: true });

/** Adresse à joindre pour cette URL, ou null si elle est interdite. */
export async function resolveTarget(url: URL, options: { allowPrivate?: boolean; resolver?: Resolver } = {}): Promise<ResolvedAddress | null> {
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!options.allowPrivate && BLOCKED_NAMES.test(host)) return null;
  const family = isIP(host);
  if (family) return options.allowPrivate || !isPrivateAddress(host) ? { address: host, family } : null;
  let addresses: ResolvedAddress[];
  try {
    addresses = await (options.resolver ?? systemResolver)(host);
  } catch {
    return null;
  }
  if (addresses.length === 0) return null;
  if (!options.allowPrivate && addresses.some((entry) => isPrivateAddress(entry.address))) return null;
  return addresses[0]!;
}

export async function pinnedRequest(
  url: URL,
  options: { allowPrivate?: boolean; resolver?: Resolver; timeoutMs?: number; maxBytes?: number; headers?: Record<string, string> } = {},
): Promise<PinnedResponse | null> {
  const target = await resolveTarget(url, options);
  if (!target) return null;
  const transport = url.protocol === "https:" ? https : http;
  const maxBytes = options.maxBytes ?? 25 * 1024 * 1024;

  return new Promise((resolve, reject) => {
    const request = transport.request(
      url,
      {
        method: "GET",
        headers: options.headers,
        timeout: options.timeoutMs ?? 15_000,
        // Résolution figée : la connexion va vers l'adresse vérifiée, quel que soit le DNS à cet instant.
        lookup: (_hostname, lookupOptions, callback) => {
          const cb = callback as (error: Error | null, address: string | ResolvedAddress[], family?: number) => void;
          if ((lookupOptions as { all?: boolean } | undefined)?.all) cb(null, [target]);
          else cb(null, target.address, target.family);
        },
      },
      (response) => {
        const declared = Number(response.headers["content-length"] ?? 0);
        if (declared > maxBytes) {
          response.destroy();
          resolve(null);
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.byteLength;
          if (size > maxBytes) {
            response.destroy();
            resolve(null);
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () => resolve({ status: response.statusCode ?? 0, headers: response.headers, bytes: new Uint8Array(Buffer.concat(chunks)), address: target.address }));
        response.on("error", reject);
      },
    );
    request.on("timeout", () => request.destroy(new Error("Délai dépassé")));
    request.on("error", reject);
    request.end();
  });
}
