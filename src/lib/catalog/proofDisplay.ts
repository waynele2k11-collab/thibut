import "server-only";
/**
 * A display-size copy of a design proof for the customer's private page, wired to the real
 * private storage and the real renderer. The rules are in proofDisplayCopy.ts: the copy is
 * made once, kept privately beside the proofs, read from there afterwards, and removed with
 * the proof file. A browser or shared cache never keeps it (the route sends
 * `private, no-store`).
 */
import { putPrivateObjectAt, readPrivateObject } from "./catalogObjects";
import { webpRendition } from "./imageRenditions";
import { createProofDisplay } from "./proofDisplayCopy";

export const PROOF_DISPLAY_WIDTH = 1600;
export const PROOF_DISPLAY_QUALITY = 82;
/** Proof uploads are at most 4096 pixels a side. */
const PROOF_MAX_PIXELS = 4096 * 4096;
/** A 1600 px WebP is far below this; anything larger at the address is not our copy. */
const COPY_MAX_BYTES = 6 * 1024 * 1024;

export const proofDisplayCopy = createProofDisplay({
  readCopy: (displayKey) => readPrivateObject(displayKey, COPY_MAX_BYTES),
  writeCopy: (displayKey, bytes) => putPrivateObjectAt(displayKey, bytes, "image/webp"),
  async render(source) {
    const rendition = await webpRendition(source, PROOF_DISPLAY_WIDTH, PROOF_DISPLAY_QUALITY, PROOF_MAX_PIXELS);
    return rendition ? rendition.bytes : null;
  },
  now: () => Date.now(),
});
