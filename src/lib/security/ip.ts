import { isIP } from "node:net";

/**
 * Adresses qui ne doivent jamais être jointes par une requête sortante du CMS (aperçu d'un site) : boucle locale,
 * réseaux privés, lien-local (dont les métadonnées cloud 169.254.169.254), partage CGNAT, multicast, réservées.
 */

function v4(parts: number[]): boolean {
  const [a, b] = parts as [number, number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

export function isPrivateAddress(address: string): boolean {
  const host = address.replace(/^\[|\]$/g, "");
  const kind = isIP(host);
  if (kind === 4) return v4(host.split(".").map(Number));
  if (kind === 6) {
    const lower = host.toLowerCase();
    if (lower === "::" || lower === "::1") return true;
    // IPv4 inclus dans une adresse IPv6 (::ffff:10.0.0.1, ::ffff:0a00:0001).
    const mapped = /^(?:::ffff:|0:0:0:0:0:ffff:)(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
    if (mapped) return v4(mapped[1]!.split(".").map(Number));
    const hex = /^(?:::ffff:|0:0:0:0:0:ffff:)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(lower);
    if (hex) {
      const high = parseInt(hex[1]!, 16);
      const low = parseInt(hex[2]!, 16);
      return v4([high >> 8, high & 255, low >> 8, low & 255]);
    }
    const groups = lower.split(":");
    const first = parseInt(groups[0] || "0", 16);
    const second = parseInt(groups[1] || "0", 16);
    // Traductions vers IPv4 (6to4 2002::/16, NAT64 64:ff9b::/96 et 64:ff9b:1::/48, Teredo 2001::/32) : l'adresse IPv4
    // embarquée peut être interne ; documentation (2001:db8::/32) : jamais légitime.
    if (first === 0x2002 || (first === 0x64 && second === 0xff9b) || (first === 0x2001 && (second === 0 || second === 0xdb8))) return true;
    return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || first >= 0xff00;
  }
  return false;
}
