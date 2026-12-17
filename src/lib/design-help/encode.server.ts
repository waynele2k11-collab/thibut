import "server-only";
/**
 * The one JPEG encode of design help (see prepare.ts). One pass: decode, encode at the given
 * quality, same pixel size. No resize, no loop.
 */
import { IMAGE_ENCODER_MAX_PIXELS, type EncodeJpegOnce } from "./prepare";

/** sharp stops by itself after this long, so a slow encode does not keep working after its answer was given up on. */
export const ENCODE_TIMEOUT_SECONDS = 12;

export const encodeJpegOnce: EncodeJpegOnce = async (bytes, quality) => {
  try {
    const sharp = (await import("sharp")).default;
    const out = await sharp(bytes, { failOn: "error", limitInputPixels: IMAGE_ENCODER_MAX_PIXELS })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality })
      .timeout({ seconds: ENCODE_TIMEOUT_SECONDS })
      .toBuffer();
    return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
  } catch {
    return null;
  }
};
