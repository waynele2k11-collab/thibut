/**
 * The sentence shown to the admin after an action (review finding CO-L6). It travels in the
 * address (`?notice=` or `?error=`), so it is signed: a sentence that this server did not
 * write, or that was written for another page or more than ten minutes ago, is not shown.
 * Nobody can put words on an admin page by handing the admin a prepared link.
 *
 * The sentences carry counts and fixed words only: never a link token and never customer text.
 */
import crypto from "node:crypto";

export const ADMIN_NOTICE_TTL_MS = 10 * 60 * 1000;
const MAX_MESSAGE = 600;
const MAX_SEALED = 2000;

export function deriveAdminNoticeKey(serverSecret: string): Buffer {
  return Buffer.from(
    crypto.hkdfSync(
      "sha256",
      Buffer.from(serverSecret, "utf8"),
      Buffer.from("thibut-custom-orders", "utf8"),
      Buffer.from("admin-notice", "utf8"),
      32
    )
  );
}

/** A key of its own for the "shown once" customer link the admin copies (never the receipt key). */
export function deriveAdminLinkKey(serverSecret: string): Buffer {
  return Buffer.from(
    crypto.hkdfSync(
      "sha256",
      Buffer.from(serverSecret, "utf8"),
      Buffer.from("thibut-custom-orders", "utf8"),
      Buffer.from("admin-shown-once-link", "utf8"),
      32
    )
  );
}

function sign(body: string, key: Uint8Array): string {
  return crypto.createHmac("sha256", key).update(body).digest("base64url");
}

export function sealAdminNotice(
  notice: { kind: "notice" | "error"; path: string; message: string },
  key: Uint8Array,
  now: Date
): string {
  const body = Buffer.from(
    JSON.stringify({
      k: notice.kind,
      p: notice.path,
      m: notice.message.slice(0, MAX_MESSAGE),
      e: now.getTime() + ADMIN_NOTICE_TTL_MS,
    }),
    "utf8"
  ).toString("base64url");
  return `${body}.${sign(body, key)}`;
}

/** The sentence, or null when it was not written by this server for this page just now. */
export function openAdminNotice(
  sealed: unknown,
  expect: { kind: "notice" | "error"; path: string },
  key: Uint8Array,
  now: Date
): string | null {
  if (typeof sealed !== "string" || sealed.length === 0 || sealed.length > MAX_SEALED) return null;
  const dot = sealed.lastIndexOf(".");
  if (dot <= 0) return null;
  const body = sealed.slice(0, dot);
  const given = Buffer.from(sealed.slice(dot + 1), "utf8");
  const wanted = Buffer.from(sign(body, key), "utf8");
  if (given.length !== wanted.length || !crypto.timingSafeEqual(given, wanted)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const record = parsed as Record<string, unknown>;
  if (record.k !== expect.kind || record.p !== expect.path) return null;
  if (typeof record.m !== "string" || record.m.length === 0 || record.m.length > MAX_MESSAGE) return null;
  if (typeof record.e !== "number" || now.getTime() >= record.e) return null;
  return record.m;
}

/** Holds a fresh customer link for the admin to copy when no email could carry it. */
export const ADMIN_LINK_COOKIE = "tb_admin_request_link";
export const ADMIN_LINK_COOKIE_TTL_MS = 5 * 60 * 1000;
