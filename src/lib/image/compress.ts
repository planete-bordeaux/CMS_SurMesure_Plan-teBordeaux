/**
 * Compression des images dans le navigateur, avant l'envoi : redimensionnement
 * (2400 px max) et conversion en WebP. SVG, PDF et GIF (animés) sont laissés tels quels.
 * Si le navigateur ne sait pas encoder en WebP (Safari), un encodeur WebAssembly
 * est chargé à la demande. Si le résultat est plus lourd que l'original, on garde l'original.
 */

const MAX_SIDE = 2400;
const QUALITY = 0.82;

export type CompressResult = { file: File; width?: number; height?: number; converted: boolean; originalSize: number };

const SKIP = /^(image\/(svg\+xml|gif)|application\/pdf)$/;

function canvasFor(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
}

async function encodeWithWasm(canvas: HTMLCanvasElement): Promise<Blob | null> {
  try {
    const { default: encode } = await import("@jsquash/webp/encode");
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const buffer = await encode(data, { quality: QUALITY * 100 });
    return new Blob([buffer], { type: "image/webp" });
  } catch {
    return null;
  }
}

export async function compressImage(file: File): Promise<CompressResult> {
  const originalSize = file.size;
  if (!file.type.startsWith("image/") || SKIP.test(file.type)) return { file, converted: false, originalSize };

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { file, converted: false, originalSize };
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = canvasFor(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) return { file, converted: false, originalSize };
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();

  let blob = await toBlob(canvas, "image/webp", QUALITY);
  if (!blob || blob.type !== "image/webp") blob = await encodeWithWasm(canvas);
  if (!blob) return { file, width, height, converted: false, originalSize };

  // Déjà optimisée et non redimensionnée : on garde l'original s'il est plus léger.
  if (blob.size >= file.size && scale === 1 && file.type === "image/webp") return { file, width, height, converted: false, originalSize };

  const name = file.name.replace(/\.[^.]+$/, "") + ".webp";
  return { file: new File([blob], name, { type: "image/webp" }), width, height, converted: true, originalSize };
}
