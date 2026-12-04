/**
 * Getting a generated image ready to be stored (docs/ORDER_AUTOMATION_PLAN.md, AU-3b fixes).
 * Pure: the encoder is passed in.
 *
 * The rule: the admin gets the picture the image service made, at its full pixel size.
 *  - The service's own bytes are stored untouched when they are a JPEG or PNG under the cap.
 *  - Otherwise ONE JPEG encode at a fixed quality, at the same pixel size, inside the time
 *    that is left. There is no second try and the picture is never made smaller.
 *  - If that is still over the cap, the image is not stored and the admin is told to choose
 *    a smaller size.
 *  - `quality` is for the one caller that has paid work in hand (an AI upscale, upscale.ts): it
 *    may ask once more at a lower fixed quality. This function itself still encodes once.
 *
 * The cap is under the host's limit on one response, because each image is read back whole
 * through an admin-only route.
 */
import { imagePixelSize, type DecodedImage } from "./image-data";

/** One stored image is never larger than this (the host answers at most about 4.5 MB). */
export const STORED_IMAGE_MAX_BYTES = 4_000_000;
export const STORED_JPEG_QUALITY = 88;
/**
 * The largest picture the encoder reads, in pixels (width times height). The one number: the
 * encoder and the enlarger are given it, and an upscale whose result would be larger is
 * refused before anything is made (upscale.ts).
 */
export const IMAGE_ENCODER_MAX_PIXELS = 40_000_000;

export interface PreparedImage {
  bytes: Uint8Array;
  mimeType: "image/jpeg" | "image/png";
  width: number;
  height: number;
  /** True when the bytes are not the image service's own. */
  reencoded: boolean;
}

export type PrepareResult =
  | { ok: true; image: PreparedImage }
  | { ok: false; why: "too-large" | "unreadable" | "no-time" | "encode-failed" };

/** One JPEG encode at the given quality and the same pixel size; null when it fails. */
export type EncodeJpegOnce = (bytes: Uint8Array, quality: number) => Promise<Uint8Array | null>;

export async function prepareForStore(
  image: DecodedImage,
  options: { encode: EncodeJpegOnce; msLeft: number; capBytes?: number; quality?: number }
): Promise<PrepareResult> {
  const cap = options.capBytes ?? STORED_IMAGE_MAX_BYTES;
  const size = imagePixelSize(image.bytes);
  if (!size) return { ok: false, why: "unreadable" };
  if (image.bytes.byteLength <= cap) {
    return { ok: true, image: { bytes: image.bytes, mimeType: image.mimeType, ...size, reencoded: false } };
  }
  if (options.msLeft <= 0) return { ok: false, why: "no-time" };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let encoded: Uint8Array | null | "late";
  try {
    const work = options.encode(image.bytes, options.quality ?? STORED_JPEG_QUALITY).catch(() => null);
    const limit = new Promise<"late">((resolve) => {
      timer = setTimeout(() => resolve("late"), options.msLeft);
    });
    encoded = await Promise.race([work, limit]);
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (encoded === "late") return { ok: false, why: "no-time" };
  if (!encoded) return { ok: false, why: "encode-failed" };
  if (encoded.byteLength > cap) return { ok: false, why: "too-large" };
  const after = imagePixelSize(encoded);
  // The encode must give a JPEG of the same pixel size, or it is not used.
  if (!after || after.width !== size.width || after.height !== size.height || encoded[0] !== 0xff || encoded[1] !== 0xd8) {
    return { ok: false, why: "encode-failed" };
  }
  return { ok: true, image: { bytes: encoded, mimeType: "image/jpeg", ...after, reencoded: true } };
}
