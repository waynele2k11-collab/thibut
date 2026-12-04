import "server-only";
/**
 * The one JPEG encode of design help (see prepare.ts). One pass: decode, encode at the given
 * quality, same pixel size. No resize, no loop.
 */
import type { EncodeJpegOnce } from "./prepare";

export const encodeJpegOnce: EncodeJpegOnce = async (bytes, quality) => {
  try {
    const sharp = (await import("sharp")).default;
    const out = await sharp(bytes, { failOn: "error", limitInputPixels: 40_000_000 })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality })
      .toBuffer();
    return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
  } catch {
    return null;
  }
};
