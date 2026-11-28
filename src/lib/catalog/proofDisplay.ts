import "server-only";
/**
 * A display-size copy of a design proof for the customer's private page. Made when asked for
 * and kept in memory for a short while (a customer's page asks for the same image a few
 * times); nothing is written to storage, and the copy is never cached by a browser or a
 * shared cache (the route sends `private, no-store`).
 */
import { webpRendition } from "./imageRenditions";
import { createSingleFlight } from "./singleFlight";

export const PROOF_DISPLAY_WIDTH = 1600;
export const PROOF_DISPLAY_QUALITY = 82;
/** Proof uploads are at most 4096 pixels a side. */
const PROOF_MAX_PIXELS = 4096 * 4096;
const KEEP_MS = 5 * 60_000;
const KEEP_ENTRIES = 12;

interface Kept {
  bytes: Uint8Array;
  sourceBytes: number;
  at: number;
}

const kept = new Map<string, Kept>();
const flight = createSingleFlight<Uint8Array | null>();

export async function proofDisplayCopy(
  proofId: string,
  source: Uint8Array
): Promise<{ bytes: Uint8Array; mimeType: "image/webp" } | null> {
  const now = Date.now();
  const cached = kept.get(proofId);
  // The same proof id and the same stored size: the same image.
  if (cached && cached.sourceBytes === source.byteLength && now - cached.at < KEEP_MS) {
    return { bytes: cached.bytes, mimeType: "image/webp" };
  }
  const bytes = await flight(`${proofId}:${source.byteLength}`, async () => {
    const rendition = await webpRendition(source, PROOF_DISPLAY_WIDTH, PROOF_DISPLAY_QUALITY, PROOF_MAX_PIXELS);
    return rendition ? rendition.bytes : null;
  });
  if (!bytes) return null;
  for (const [key, entry] of kept) {
    if (now - entry.at >= KEEP_MS) kept.delete(key);
  }
  while (kept.size >= KEEP_ENTRIES) {
    const oldest = kept.keys().next().value;
    if (oldest === undefined) break;
    kept.delete(oldest);
  }
  kept.set(proofId, { bytes, sourceBytes: source.byteLength, at: now });
  return { bytes, mimeType: "image/webp" };
}
