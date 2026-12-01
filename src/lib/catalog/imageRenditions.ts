import "server-only";
/**
 * Making picture files with sharp: the sized display files, the print original written again
 * from its pixels, and a display-size copy of a design proof. Every decode has a pixel limit.
 */
import crypto from "node:crypto";
import sharp from "sharp";
import { withPngDpi } from "@/lib/keepsake-editor/png";

export interface Rendition {
  bytes: Uint8Array;
  width: number;
  height: number;
  sha256: string;
}

function sha256Of(bytes: Uint8Array): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

/**
 * A WebP copy of a picture at the given width. Never enlarges: a narrower picture keeps its
 * own size. Metadata is dropped. Null when the picture cannot be decoded within the limit.
 */
export async function webpRendition(
  source: Uint8Array,
  width: number,
  quality: number,
  maxInputPixels: number
): Promise<Rendition | null> {
  try {
    const encoded = await sharp(source, { limitInputPixels: maxInputPixels, failOn: "error" })
      .rotate()
      .resize({ width, withoutEnlargement: true, fit: "inside" })
      .webp({ quality, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    const bytes = new Uint8Array(encoded.data);
    return { bytes, width: encoded.info.width, height: encoded.info.height, sha256: sha256Of(bytes) };
  } catch {
    return null;
  }
}

/**
 * The print original, written again from its decoded pixels as a PNG. PNG is lossless, so the
 * pixels are unchanged; anything else that was in the file (text chunks, profiles) is not
 * copied. The print resolution is written into the file. Null when the bytes are not a PNG
 * that decodes within the limits.
 */
export async function pngOriginal(
  source: Uint8Array,
  dpi: number,
  limits: { maxPixels: number; maxSide: number }
): Promise<Rendition | null> {
  try {
    const image = sharp(source, { limitInputPixels: limits.maxPixels, failOn: "error" });
    const metadata = await image.metadata();
    if (metadata.format !== "png" || !metadata.width || !metadata.height) return null;
    if (metadata.width > limits.maxSide || metadata.height > limits.maxSide) return null;
    if (metadata.width * metadata.height > limits.maxPixels) return null;
    const encoded = await sharp(source, { limitInputPixels: limits.maxPixels, failOn: "error" })
      .png({ compressionLevel: 6 })
      .toBuffer({ resolveWithObject: true });
    // sharp drops every metadata chunk; the print resolution is then written back in.
    const bytes = withPngDpi(new Uint8Array(encoded.data), dpi);
    return { bytes, width: encoded.info.width, height: encoded.info.height, sha256: sha256Of(bytes) };
  } catch {
    return null;
  }
}
