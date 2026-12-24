/**
 * Upload tickets. A customer's image is uploaded on its own, before the form is sent; the
 * server stores it privately and hands the browser a ticket. The form then carries tickets,
 * not files. A ticket is sealed (AES-256-GCM): the browser cannot read where the file is
 * stored, cannot change what it describes, and cannot make one up. Uses node:crypto only.
 */
import crypto from "node:crypto";
import { openSecret, sealSecret } from "../auth/secret-box";
import { isUploadPurpose, type UploadPurpose } from "./upload-rules";

export const UPLOAD_TICKET_TTL_MS = 2 * 60 * 60 * 1000;
export const UPLOAD_TICKET_MAX_LENGTH = 2000;

export interface UploadTicketPayload {
  /** The upload session (one visit to the form) the image was uploaded in. */
  sessionId: string;
  purpose: UploadPurpose;
  objectKey: string;
  mimeType: string;
  sha256: string;
  width: number;
  height: number;
  sizeBytes: number;
  /** Milliseconds since the epoch after which the ticket is refused. */
  expiresAt: number;
}

/** One key for tickets only, derived from a server secret of at least 32 characters. */
export function deriveUploadTicketKey(serverSecret: string): Buffer {
  const secret = typeof serverSecret === "string" ? serverSecret.trim() : "";
  if (secret.length < 32) {
    throw new Error("The server secret for upload tickets is missing or shorter than 32 characters");
  }
  return Buffer.from(
    crypto.hkdfSync(
      "sha256",
      Buffer.from(secret, "utf8"),
      Buffer.from("thibut-custom-orders", "utf8"),
      Buffer.from("upload-ticket", "utf8"),
      32
    )
  );
}

const SESSION_ID = /^[0-9a-f]{32}$/;

/** The forms that take uploads: the custom request, the Personalize form, the artist application. */
export const UPLOAD_FORM_KINDS = ["request", "personalize", "application"] as const;
export type UploadFormKind = (typeof UPLOAD_FORM_KINDS)[number];

function isUploadFormKind(value: unknown): value is UploadFormKind {
  return typeof value === "string" && (UPLOAD_FORM_KINDS as readonly string[]).includes(value);
}

/**
 * An upload session: issued when the form page is shown, sent with every upload and again
 * with the form. It ties each uploaded image to one visit, caps how many images that visit may
 * upload, and stops a ticket from one form being used on another. Sealed like a ticket.
 */
export interface UploadSession {
  sessionId: string;
  expiresAt: number;
  /**
   * Which form the session was issued for. A form accepts only a session of its own kind, so
   * an image uploaded from one form can never be sent with another (review of stage A1, L1).
   * Absent on a session issued before the kinds existed: such a session lives two hours at
   * most and still counts on the two forms that existed then (see openFormUploadSession).
   */
  form?: UploadFormKind;
  /**
   * Set on a session issued by a customer's private page for a replacement photo: the
   * request it belongs to and the hash of the link it was issued under. Such a session
   * uploads for that request only, and stops counting once the link is replaced.
   */
  swap?: SwapBinding;
}

export interface SwapBinding {
  requestId: string;
  tokenHash: string;
}

export const UPLOAD_SESSION_MAX_LENGTH = 600;
/** A replacement-photo session is short-lived: the page issues a fresh one each time it is shown. */
export const SWAP_SESSION_TTL_MS = 30 * 60 * 1000;

/** A session for replacement photos, bound to one request and the link it was issued under. */
export function newSwapUploadSession(now: Date, requestId: string, tokenHash: string): UploadSession {
  return {
    sessionId: crypto.randomBytes(16).toString("hex"),
    expiresAt: now.getTime() + SWAP_SESSION_TTL_MS,
    swap: { requestId, tokenHash },
  };
}

export function newUploadSession(now: Date, form?: UploadFormKind): UploadSession {
  return {
    sessionId: crypto.randomBytes(16).toString("hex"),
    expiresAt: now.getTime() + UPLOAD_TICKET_TTL_MS,
    ...(form ? { form } : {}),
  };
}

export function sealUploadSession(session: UploadSession, key: Uint8Array): string {
  const body = {
    v: 1,
    kind: "session",
    sessionId: session.sessionId,
    expiresAt: session.expiresAt,
    ...(session.swap
      ? { purpose: "swap", requestId: session.swap.requestId, tokenHash: session.swap.tokenHash }
      : session.form
        ? { form: session.form }
        : {}),
  };
  return sealSecret(Buffer.from(JSON.stringify(body), "utf8"), key);
}

/** Null when malformed, altered, sealed with another key, expired, or not a session at all. */
export function openUploadSession(sealed: unknown, key: Uint8Array, now: Date): UploadSession | null {
  if (typeof sealed !== "string" || sealed.length === 0 || sealed.length > UPLOAD_SESSION_MAX_LENGTH) {
    return null;
  }
  const plain = openSecret(sealed, key);
  if (!plain) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(plain.toString("utf8"));
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  if (record.v !== 1 || record.kind !== "session") return null;
  if (typeof record.sessionId !== "string" || !SESSION_ID.test(record.sessionId)) return null;
  if (typeof record.expiresAt !== "number" || now.getTime() >= record.expiresAt) return null;
  if (record.purpose === undefined) {
    // A form's session. A kind it does not know is refused, never read as "no kind".
    if (record.form === undefined) return { sessionId: record.sessionId, expiresAt: record.expiresAt };
    if (!isUploadFormKind(record.form)) return null;
    return { sessionId: record.sessionId, expiresAt: record.expiresAt, form: record.form };
  }
  // Anything other than a well-formed swap session is refused, not read as a form session.
  if (record.purpose !== "swap" || record.form !== undefined) return null;
  if (typeof record.requestId !== "string" || record.requestId.length === 0 || record.requestId.length > 100) {
    return null;
  }
  if (typeof record.tokenHash !== "string" || !/^[0-9a-f]{64}$/.test(record.tokenHash)) return null;
  return {
    sessionId: record.sessionId,
    expiresAt: record.expiresAt,
    swap: { requestId: record.requestId, tokenHash: record.tokenHash },
  };
}

/**
 * A form's own session: one issued for a replacement photo does not count on a form, and a
 * session issued for another form does not count on this one. So a ticket uploaded from the
 * artist application can never be sent with a custom request, or the reverse.
 *
 * A session with no kind was issued before the kinds existed (a form left open across that
 * deploy; it expires within two hours). It still counts on the custom request and Personalize
 * forms, which shared sessions then, and never on the artist application, which is newer
 * than the kinds. The server only ever issues sessions with a kind now, and a session cannot
 * be made or altered by anyone else: it is sealed.
 */
export function openFormUploadSession(
  sealed: unknown,
  key: Uint8Array,
  now: Date,
  form: UploadFormKind
): UploadSession | null {
  const session = openUploadSession(sealed, key, now);
  if (!session || session.swap) return null;
  if (session.form === undefined) return form === "application" ? null : session;
  return session.form === form ? session : null;
}

/**
 * A replacement-photo session for exactly this request and this link. A form's session, a
 * session issued for another request, and one issued under a link that was since replaced
 * are all refused.
 */
export function openSwapUploadSession(
  sealed: unknown,
  key: Uint8Array,
  now: Date,
  requestId: string,
  tokenHash: string
): UploadSession | null {
  const session = openUploadSession(sealed, key, now);
  if (!session?.swap) return null;
  return session.swap.requestId === requestId && session.swap.tokenHash === tokenHash ? session : null;
}

export function sealUploadTicket(payload: UploadTicketPayload, key: Uint8Array): string {
  return sealSecret(Buffer.from(JSON.stringify({ v: 1, kind: "ticket", ...payload }), "utf8"), key);
}

function isPositiveInt(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= max;
}

/**
 * Opens a ticket. Null when it is malformed, altered, sealed with another key, expired, or
 * for a different purpose than the field it arrived in.
 */
export function openUploadTicket(
  ticket: unknown,
  key: Uint8Array,
  now: Date,
  expectedPurpose: UploadPurpose
): UploadTicketPayload | null {
  if (typeof ticket !== "string" || ticket.length === 0 || ticket.length > UPLOAD_TICKET_MAX_LENGTH) {
    return null;
  }
  const plain = openSecret(ticket, key);
  if (!plain) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(plain.toString("utf8"));
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  if (record.v !== 1 || record.kind !== "ticket") return null;
  if (typeof record.sessionId !== "string" || !SESSION_ID.test(record.sessionId)) return null;
  if (!isUploadPurpose(record.purpose) || record.purpose !== expectedPurpose) return null;
  if (typeof record.objectKey !== "string" || record.objectKey.length === 0 || record.objectKey.length > 1000) {
    return null;
  }
  if (record.mimeType !== "image/png" && record.mimeType !== "image/webp") return null;
  if (typeof record.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(record.sha256)) return null;
  if (!isPositiveInt(record.width, 20000) || !isPositiveInt(record.height, 20000)) return null;
  if (!isPositiveInt(record.sizeBytes, 50 * 1024 * 1024)) return null;
  if (typeof record.expiresAt !== "number" || !Number.isFinite(record.expiresAt)) return null;
  if (now.getTime() >= record.expiresAt) return null;
  return {
    sessionId: record.sessionId,
    purpose: record.purpose,
    objectKey: record.objectKey,
    mimeType: record.mimeType,
    sha256: record.sha256,
    width: record.width,
    height: record.height,
    sizeBytes: record.sizeBytes,
    expiresAt: record.expiresAt,
  };
}

/**
 * The confirmation page learns the new request's number and link from a short-lived sealed
 * cookie, so neither ever appears in an address. Same sealing, a key of its own.
 */
export function deriveReceiptKey(serverSecret: string): Buffer {
  const secret = typeof serverSecret === "string" ? serverSecret.trim() : "";
  if (secret.length < 32) {
    throw new Error("The server secret for receipts is missing or shorter than 32 characters");
  }
  return Buffer.from(
    crypto.hkdfSync(
      "sha256",
      Buffer.from(secret, "utf8"),
      Buffer.from("thibut-custom-orders", "utf8"),
      Buffer.from("request-receipt", "utf8"),
      32
    )
  );
}

export const RECEIPT_TTL_MS = 15 * 60 * 1000;

export interface RequestReceipt {
  requestNumber: string;
  /** The private link token, shown once. Null for a request held for review. */
  token: string | null;
  emailed: boolean;
  /** The request is held for review: no link is shown or sent yet. */
  held?: boolean;
  expiresAt: number;
}

export function sealReceipt(receipt: RequestReceipt, key: Uint8Array): string {
  return sealSecret(Buffer.from(JSON.stringify({ v: 1, ...receipt }), "utf8"), key);
}

export function openReceipt(sealed: unknown, key: Uint8Array, now: Date): RequestReceipt | null {
  if (typeof sealed !== "string" || sealed.length === 0 || sealed.length > 1000) return null;
  const plain = openSecret(sealed, key);
  if (!plain) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(plain.toString("utf8"));
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  if (record.v !== 1) return null;
  if (typeof record.requestNumber !== "string" || !/^TBR-[0-9A-Z]{8}$/.test(record.requestNumber)) {
    return null;
  }
  const held = record.held === true;
  if (held ? record.token !== null : typeof record.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(record.token)) {
    return null;
  }
  if (typeof record.emailed !== "boolean") return null;
  if (typeof record.expiresAt !== "number" || now.getTime() >= record.expiresAt) return null;
  return {
    requestNumber: record.requestNumber,
    token: held ? null : (record.token as string),
    emailed: record.emailed,
    ...(held ? { held: true } : {}),
    expiresAt: record.expiresAt,
  };
}

export const DEPOSIT_RETURN_COOKIE = "tb_deposit_return";
export const DEPOSIT_RETURN_PATH = "/custom/deposit-return";
export const DEPOSIT_RETURN_TTL_MS = 60 * 60 * 1000;

export function deriveDepositReturnKey(serverSecret: string): Buffer {
  const secret = typeof serverSecret === "string" ? serverSecret.trim() : "";
  if (secret.length < 32) {
    throw new Error("The server secret for deposit returns is missing or shorter than 32 characters");
  }
  return Buffer.from(
    crypto.hkdfSync(
      "sha256",
      Buffer.from(secret, "utf8"),
      Buffer.from("thibut-custom-orders", "utf8"),
      Buffer.from("deposit-return", "utf8"),
      32
    )
  );
}

export interface DepositReturnPayload {
  token: string;
  lang: "en" | "vi" | null;
  expiresAt: number;
}

/**
 * Seals the customer's private link token into an HttpOnly cookie scoped to `/custom/deposit-return`
 * so Stripe's `success_url`/`cancel_url` and `WebhookEvent.payloadJson` NEVER see `/r/[token]`
 * (Wave 4a audit W4A-C1).
 */
export function sealDepositReturn(payload: DepositReturnPayload, key: Uint8Array): string {
  return sealSecret(Buffer.from(JSON.stringify({ v: 1, kind: "deposit-return", ...payload }), "utf8"), key);
}

export function openDepositReturn(
  sealed: unknown,
  key: Uint8Array,
  now: Date
): DepositReturnPayload | null {
  if (typeof sealed !== "string" || sealed.length === 0 || sealed.length > 2048) return null;
  const plain = openSecret(sealed, key);
  if (!plain) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(plain.toString("utf8"));
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const rec = parsed as Record<string, unknown>;
  if (rec.v !== 1 || rec.kind !== "deposit-return") return null;
  if (typeof rec.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(rec.token)) return null;
  if (rec.lang !== null && rec.lang !== "en" && rec.lang !== "vi") return null;
  if (typeof rec.expiresAt !== "number" || now.getTime() >= rec.expiresAt) return null;
  return { token: rec.token, lang: rec.lang, expiresAt: rec.expiresAt };
}
