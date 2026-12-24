/**
 * Pure HMAC-SHA256 signature verification & Zod payload validation for fulfillment tracking
 * webhooks (`/api/webhooks/fulfillment`, Wave 5 / TB-M06).
 *
 * Security invariants:
 *  - Constant-time signature verification (`crypto.timingSafeEqual`) over the exact trimmed
 *    Unix-seconds timestamp header (audit W5-M3).
 *  - 5-minute replay window on the signed Unix timestamp header (`x-thibut-fulfillment-timestamp`).
 *  - Strict Zod schema rejecting arbitrary/oversized fields, control characters, URLs in
 *    tracking numbers, and unknown status values.
 */
import crypto from "node:crypto";
import { z } from "zod";

export const FULFILLMENT_WEBHOOK_MAX_SKEW_MS = 5 * 60 * 1000;
export const FULFILLMENT_WEBHOOK_MAX_BODY_BYTES = 64 * 1024;
export const WEBHOOK_OCCURRED_AT_MAX_SKEW_MS = 30 * 24 * 60 * 60 * 1000;

/** Strict safe character sets blocking control chars, newlines, and URL schemes (W5-M3). */
export const TRACKING_CARRIER_REGEX = /^[A-Za-z0-9 ._-]{1,40}$/;
export const TRACKING_NUMBER_REGEX = /^[A-Za-z0-9_-]{3,64}$/;
const UNIX_SECONDS_HEADER = /^[1-9]\d{9,10}$/;

export const WEBHOOK_JOB_STATUSES = [
  "ACCEPTED",
  "MANUFACTURING",
  "SHIPPED",
  "DELIVERED",
  "EXCEPTION",
] as const;

export const TrackingWebhookPayloadSchema = z.strictObject({
  eventId: z.string().trim().min(4).max(120),
  vendorReference: z.string().trim().min(3).max(120),
  status: z.enum(WEBHOOK_JOB_STATUSES),
  trackingCarrier: z
    .string()
    .trim()
    .regex(TRACKING_CARRIER_REGEX, "Invalid tracking carrier")
    .nullable()
    .optional(),
  trackingNumber: z
    .string()
    .trim()
    .regex(TRACKING_NUMBER_REGEX, "Invalid tracking number")
    .nullable()
    .optional(),
  note: z.string().trim().max(300).nullable().optional(),
  occurredAt: z.string().datetime().optional(),
});

export type TrackingWebhookPayload = z.infer<typeof TrackingWebhookPayloadSchema>;

/** Clamps an optional webhook `occurredAt` ISO timestamp within ±30 days of `now` (audit W5-M3). */
export function clampWebhookOccurredAt(occurredAt: string | undefined, now: Date = new Date()): Date {
  if (!occurredAt) return now;
  const parsed = new Date(occurredAt);
  if (Number.isNaN(parsed.getTime())) return now;
  if (Math.abs(parsed.getTime() - now.getTime()) > WEBHOOK_OCCURRED_AT_MAX_SKEW_MS) {
    return now;
  }
  return parsed;
}

/** Computes `sha256=<hex>` over `${timestampHeader}.${rawBody}`. */
export function signFulfillmentWebhookPayload(
  rawBody: string,
  timestampSec: number | string,
  secret: string
): string {
  const ts = typeof timestampSec === "number" ? String(Math.trunc(timestampSec)) : timestampSec.trim();
  const mac = crypto
    .createHmac("sha256", secret)
    .update(`${ts}.${rawBody}`, "utf8")
    .digest("hex");
  return `sha256=${mac}`;
}

export function verifyFulfillmentWebhookSignature(input: {
  rawBody: string;
  timestampHeader: string | null;
  signatureHeader: string | null;
  secret: string;
  nowMs?: number;
}): { ok: true } | { ok: false; reason: "MISSING_SECRET" | "BAD_TIMESTAMP" | "EXPIRED" | "BAD_SIGNATURE" } {
  const secret = input.secret.trim();
  if (secret.length < 16) {
    return { ok: false, reason: "MISSING_SECRET" };
  }
  const trimmedTs = input.timestampHeader?.trim() ?? "";
  // Audit W5-M3: reject leading zeros and millisecond timestamps; sign exact header string.
  if (!UNIX_SECONDS_HEADER.test(trimmedTs)) {
    return { ok: false, reason: "BAD_TIMESTAMP" };
  }
  const timestampSec = Number.parseInt(trimmedTs, 10);
  if (!Number.isSafeInteger(timestampSec) || timestampSec <= 0) {
    return { ok: false, reason: "BAD_TIMESTAMP" };
  }
  const nowMs = input.nowMs ?? Date.now();
  const skewMs = Math.abs(nowMs - timestampSec * 1000);
  if (skewMs > FULFILLMENT_WEBHOOK_MAX_SKEW_MS) {
    return { ok: false, reason: "EXPIRED" };
  }
  const provided = input.signatureHeader?.trim() ?? "";
  if (!/^sha256=[a-f0-9]{64}$/i.test(provided)) {
    return { ok: false, reason: "BAD_SIGNATURE" };
  }
  const expected = signFulfillmentWebhookPayload(input.rawBody, trimmedTs, secret);
  const a = Buffer.from(provided.toLowerCase(), "utf8");
  const b = Buffer.from(expected.toLowerCase(), "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, reason: "BAD_SIGNATURE" };
  }
  return { ok: true };
}
