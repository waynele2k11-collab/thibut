/**
 * The display-size copy of a design proof, made once and kept in private storage.
 *
 * The customer's private page shows a proof at display size. The copy is rendered the first
 * time it is asked for, stored privately at an address worked out from the proof file's own
 * address, and read from there afterwards: a later view, on any server process, renders
 * nothing. The copy belongs to the proof: it is removed when the proof file is removed (see
 * custom-orders/private-files), and it is only ever read after the route has checked the
 * customer's link and that the proof was sent to them.
 *
 * This file holds the rules and takes its storage and its renderer as ports, so the rules are
 * tested with fakes. No I/O here.
 */
import crypto from "node:crypto";
import { createSingleFlight } from "./singleFlight";

export const PROOF_FOLDER = "custom-request-proofs";
export const PROOF_DISPLAY_FOLDER = "custom-request-proof-display";
/** After a failed render or a failed write, this long passes before another attempt. */
export const PROOF_DISPLAY_RETRY_MS = 5 * 60_000;
const FAILURES_KEPT = 200;
const LOCAL_PREFIX = "local-private://";

/**
 * Where the display copy of a proof file is kept: the same private store, the display
 * folder, and a name that is a hash of the proof file's address (which already carries a
 * random part, so the name cannot be guessed). Null for anything that is not a proof file
 * in private storage; such a file gets no stored copy.
 */
export function proofDisplayKey(sourceKey: unknown): string | null {
  if (typeof sourceKey !== "string" || sourceKey.length === 0 || sourceKey.length > 2048) return null;
  const name = `${crypto.createHash("sha256").update(sourceKey).digest("hex")}.webp`;
  if (sourceKey.startsWith(LOCAL_PREFIX)) {
    const relative = sourceKey.slice(LOCAL_PREFIX.length);
    if (!/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9._-]+$/.test(relative)) return null;
    if (!relative.startsWith(`${PROOF_FOLDER}/`)) return null;
    return `${LOCAL_PREFIX}${PROOF_DISPLAY_FOLDER}/${name}`;
  }
  let url: URL;
  try {
    url = new URL(sourceKey);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || !host.endsWith(".blob.vercel-storage.com")) return null;
  if (host.endsWith(".public.blob.vercel-storage.com")) return null;
  if (!url.pathname.startsWith(`/${PROOF_FOLDER}/`)) return null;
  return `https://${host}/${PROOF_DISPLAY_FOLDER}/${name}`;
}

export interface ProofDisplayPorts {
  /** The stored copy at this address, or null when there is none. */
  readCopy(displayKey: string): Promise<Uint8Array | null>;
  /** Stores the copy at exactly this address. False when it could not be stored. */
  writeCopy(displayKey: string, bytes: Uint8Array): Promise<boolean>;
  /** Renders the display-size WebP from the proof file. Null when it cannot be made. */
  render(source: Uint8Array): Promise<Uint8Array | null>;
  now(): number;
}

export type ProofDisplayResult =
  /** The display copy: read from storage, or made just now. */
  | { kind: "copy"; bytes: Uint8Array; mimeType: "image/webp"; made: boolean }
  /** No copy could be made; the caller sends the proof file itself. */
  | { kind: "source"; bytes: Uint8Array }
  | null;

/**
 * Returns a function that answers a request for one proof's display copy. `readSource` is
 * only called when no stored copy exists, so a normal view never loads the full proof file.
 */
export function createProofDisplay(ports: ProofDisplayPorts) {
  const flight = createSingleFlight<Uint8Array | null>();
  const failedUntil = new Map<string, number>();

  function noteFailure(displayKey: string): void {
    while (failedUntil.size >= FAILURES_KEPT) {
      const oldest = failedUntil.keys().next().value;
      if (oldest === undefined) break;
      failedUntil.delete(oldest);
    }
    failedUntil.set(displayKey, ports.now() + PROOF_DISPLAY_RETRY_MS);
  }

  return async function proofDisplay(
    sourceKey: string,
    readSource: () => Promise<Uint8Array | null>
  ): Promise<ProofDisplayResult> {
    const displayKey = proofDisplayKey(sourceKey);
    if (displayKey) {
      const stored = await ports.readCopy(displayKey).catch(() => null);
      if (stored) return { kind: "copy", bytes: stored, mimeType: "image/webp", made: false };
    }
    const source = await readSource();
    if (!source) return null;
    if (!displayKey) return { kind: "source", bytes: source };
    const retryAt = failedUntil.get(displayKey);
    if (retryAt !== undefined) {
      // A recent attempt failed: no new render until the wait is over.
      if (ports.now() < retryAt) return { kind: "source", bytes: source };
      failedUntil.delete(displayKey);
    }
    // One render per proof at a time in this process; the others wait for the same result.
    const made = await flight(displayKey, async () => {
      const bytes = await ports.render(source).catch(() => null);
      if (!bytes) {
        noteFailure(displayKey);
        return null;
      }
      const kept = await ports.writeCopy(displayKey, bytes).catch(() => false);
      // Not stored: this answer still uses the copy, and the next view tries again later.
      if (!kept) noteFailure(displayKey);
      return bytes;
    });
    if (!made) return { kind: "source", bytes: source };
    return { kind: "copy", bytes: made, mimeType: "image/webp", made: true };
  };
}
