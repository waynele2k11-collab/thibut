import "server-only";
/**
 * The free enlargement of design help (docs/ORDER_AUTOMATION_PLAN.md, AU-3c). Kept apart from
 * encode.server.ts, whose one JPEG encode never resizes.
 */
import { IMAGE_ENCODER_MAX_PIXELS } from "./prepare";

/** sharp stops by itself after this long (the use case gives up on it sooner than that). */
export const ENLARGE_TIMEOUT_SECONDS = 12;

/**
 * "Enlarge 2x (free)": plain Lanczos resampling to exactly the given size and ONE JPEG encode,
 * on this server. No outside service, no loop. Null when it fails (sharp missing, a file that
 * will not decode).
 */
export async function enlargeOnce(bytes: Uint8Array, width: number, height: number, quality: number): Promise<Uint8Array | null> {
  try {
    const sharp = (await import("sharp")).default;
    const out = await sharp(bytes, { failOn: "error", limitInputPixels: IMAGE_ENCODER_MAX_PIXELS })
      .flatten({ background: "#ffffff" })
      .resize(width, height, { kernel: "lanczos3", fit: "fill" })
      .jpeg({ quality })
      .timeout({ seconds: ENLARGE_TIMEOUT_SECONDS })
      .toBuffer();
    return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
  } catch {
    return null;
  }
}
