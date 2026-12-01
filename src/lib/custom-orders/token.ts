/**
 * The private customer link (docs/CUSTOM_ORDER_PLAN.md, section 7), and the request number.
 * The token is 32 random bytes; only its SHA-256 hash is stored, so a copy of the database
 * does not open anyone's request. Uses node:crypto only.
 */
import crypto from "node:crypto";

export const LINK_TOKEN_BYTES = 32;
/** 32 bytes in base64url, no padding. */
const LINK_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
/** The link keeps working until this long after the request closes. */
export const LINK_DAYS_AFTER_CLOSE = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export function generateLinkToken(): string {
  return crypto.randomBytes(LINK_TOKEN_BYTES).toString("base64url");
}

export function isWellFormedLinkToken(token: unknown): token is string {
  return typeof token === "string" && LINK_TOKEN_PATTERN.test(token);
}

/** Hex SHA-256 of the token. This, never the token, goes in the database and is looked up. */
export function hashLinkToken(token: string): string {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

/** Constant-time check of a presented token against a stored hash. */
export function verifyLinkToken(token: unknown, storedHash: unknown): boolean {
  if (!isWellFormedLinkToken(token)) return false;
  if (typeof storedHash !== "string" || !/^[0-9a-f]{64}$/.test(storedHash)) return false;
  const presented = Buffer.from(hashLinkToken(token), "hex");
  const stored = Buffer.from(storedHash, "hex");
  return presented.length === stored.length && crypto.timingSafeEqual(presented, stored);
}

/** A null expiry means the request is still open: the link works. */
export function isLinkExpired(linkExpiresAt: Date | null | undefined, now: Date): boolean {
  if (!linkExpiresAt) return false;
  return now.getTime() >= linkExpiresAt.getTime();
}

/** Set when a request closes. */
export function linkExpiryAfterClose(closedAt: Date): Date {
  return new Date(closedAt.getTime() + LINK_DAYS_AFTER_CLOSE * DAY_MS);
}

export interface RotatedLink {
  /** Goes to the customer once, in the email or on the page. Never stored or logged. */
  token: string;
  /** Replaces the stored hash, which ends the old link. */
  tokenHash: string;
}

/** A fresh token each time a quote or a design is sent. */
export function rotateLinkToken(): RotatedLink {
  const token = generateLinkToken();
  return { token, tokenHash: hashLinkToken(token) };
}

export function customerLinkPath(token: string): string {
  return `/r/${token}`;
}

// No 0/O, 1/I/L: the number is read aloud and typed by hand.
const REQUEST_NUMBER_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const REQUEST_NUMBER_PATTERN = /^TBR-[2-9A-HJKMNP-Z]{8}$/;

/** "TBR-7K2M9QXD". An identifier, not a secret: it opens nothing on its own. */
export function generateRequestNumber(): string {
  let out = "";
  while (out.length < 8) {
    const byte = crypto.randomBytes(1)[0];
    // 248 is the largest multiple of 31 under 256: reject above it so no letter is favoured.
    if (byte >= 248) continue;
    out += REQUEST_NUMBER_ALPHABET[byte % REQUEST_NUMBER_ALPHABET.length];
  }
  return `TBR-${out}`;
}
