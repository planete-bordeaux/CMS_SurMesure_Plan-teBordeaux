/**
 * Détection du vrai type d'un fichier à partir de ses premiers octets (signature),
 * sans faire confiance à l'extension ni au type annoncé par le navigateur.
 */

export type DetectedType = { mime: string; extensions: string[] };

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) => signature.every((b, i) => bytes[offset + i] === b);
const ascii = (bytes: Uint8Array, start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));

export function detectType(bytes: Uint8Array): DetectedType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { mime: "image/jpeg", extensions: ["jpg", "jpeg"] };
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: "image/png", extensions: ["png"] };
  if (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a") return { mime: "image/gif", extensions: ["gif"] };
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return { mime: "image/webp", extensions: ["webp"] };
  if (ascii(bytes, 4, 8) === "ftyp") {
    const brands = ascii(bytes, 8, Math.min(bytes.length, 64));
    if (/avif|avis/.test(brands)) return { mime: "image/avif", extensions: ["avif"] };
  }
  if (ascii(bytes, 0, 5) === "%PDF-") return { mime: "application/pdf", extensions: ["pdf"] };
  if (looksLikeSvg(bytes)) return { mime: "image/svg+xml", extensions: ["svg"] };
  return null;
}

function looksLikeSvg(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false; // un SVG est du texte
  const head = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.subarray(0, 4096))
    .replace(/^﻿/, "")
    .replace(/<\?xml[\s\S]*?\?>/, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<!DOCTYPE[\s\S]*?>/i, "")
    .trimStart();
  return /^<svg[\s>]/i.test(head);
}
