/**
 * The artist studio (stage A2 of the artist area, docs/PHASE2_PLAN.md): the rules of signing
 * in and of the session. Pure: no database, no framework, no email. Founder's decisions of
 * 20 December 2026: an artist is invited by the administrator, signs in with a one-time code
 * sent by email (no password), and sees only their own data.
 *
 * SEPARATE FROM EVERYTHING ELSE THAT SIGNS IN. The studio has its own secret
 * (ARTIST_SESSION_SECRET), its own cookie, its own tables (migration 0025) and its own check
 * (requireArtist / assertArtistApi in studioSession.ts). It never reads or writes the User
 * table to sign anyone in: an artist's User row stays without an email, CLOSED and without a
 * role (artistUserData in artist.ts), so the admin checks (which need an admin credential, an
 * admin session, an ACTIVE user and the ADMIN role) and the paused marketplace's "signed-in
 * customer" (getSessionUser, which answers "nobody") can never take an artist for theirs.
 *
 * The studio is OPTIONAL. Without a usable ARTIST_SESSION_SECRET the studio is closed (its
 * sign-in page says so; admin refuses invitations and names the variable) and the rest of the
 * site runs: the variable is deliberately not in the list that stops the site from starting.
 */
import crypto from "node:crypto";
import { isPlaceholderSecret } from "../security/placeholder";

export const STUDIO_SECRET_ENV = "ARTIST_SESSION_SECRET";
export const STUDIO_SECRET_MIN_LENGTH = 32;

/**
 * Secrets the studio's must never equal, above all: each signs or seals something else.
 * Sharing one would let a value made for one purpose be tried for another.
 */
export const OTHER_SECRET_ENVS = [
  "ADMIN_SESSION_SECRET",
  "DEVICE_TRUST_SECRET",
  "DOWNLOAD_TOKEN_SECRET",
  "ANON_SESSION_SECRET",
  "FULFILLMENT_SECRET_KEY",
] as const;

type Env = Record<string, string | undefined>;

/** A variable that holds a secret, a key or a token, by its name ("STRIPE_WEBHOOK_SECRET", "RESEND_API_KEY"). */
const SECRET_LIKE_NAME = /SECRET|KEY|TOKEN/i;

/**
 * The names (never the values) of every OTHER variable that is set and whose name says it
 * holds a secret, a key or a token: the five above and any other (review of stage A2, L6).
 */
export function otherSecretEnvNames(env: Env = process.env): string[] {
  const names = new Set<string>(OTHER_SECRET_ENVS);
  for (const name of Object.keys(env)) {
    if (name !== STUDIO_SECRET_ENV && SECRET_LIKE_NAME.test(name)) names.add(name);
  }
  return [...names].filter((name) => typeof env[name] === "string" && (env[name] as string).trim().length > 0);
}

/**
 * The studio's secret when it is usable: set, at least 32 characters, not a value copied from
 * an example file, and not the same as any other secret, key or token of the site (compared
 * by value here and nowhere shown or logged). Otherwise null, which means "the studio is closed".
 */
export function studioSecret(env: Env = process.env): string | null {
  const value = env[STUDIO_SECRET_ENV];
  if (typeof value !== "string") return null;
  const secret = value.trim();
  if (secret.length < STUDIO_SECRET_MIN_LENGTH || isPlaceholderSecret(secret)) return null;
  for (const name of otherSecretEnvNames(env)) {
    if ((env[name] as string).trim() === secret) return null;
  }
  return secret;
}

export function isStudioConfigured(env: Env = process.env): boolean {
  return studioSecret(env) !== null;
}

export const STUDIO_SECRET_MISSING_TEXT =
  "The artist studio is closed on this site: ARTIST_SESSION_SECRET is not set, is shorter than 32 characters, is an example value, or is the same as another secret, key or token of this site. Generate one with “openssl rand -hex 32”, add it in Vercel (Production) as ARTIST_SESSION_SECRET, and redeploy (docs/HANDOFF.md).";
export const STUDIO_EMAIL_MISSING_TEXT =
  "Email is not set up on this site (RESEND_API_KEY), so a sign-in code cannot be sent and nobody can sign in to the studio. Set it up first (docs/HANDOFF.md).";
export const STUDIO_MIGRATION_TEXT =
  "The artist studio is not set up in this database yet: apply migration 0025 (docs/HANDOFF.md), then reload this page.";

export type StudioKeyPurpose = "sign-in-code" | "session-token" | "email-hash" | "client-hash";

/** One independent 256-bit key per purpose, derived from the studio's own secret only. */
export function deriveStudioKey(secret: string, purpose: StudioKeyPurpose): Buffer {
  const trimmed = typeof secret === "string" ? secret.trim() : "";
  if (trimmed.length < STUDIO_SECRET_MIN_LENGTH) {
    throw new Error("ARTIST_SESSION_SECRET is missing or shorter than 32 characters");
  }
  return Buffer.from(
    crypto.hkdfSync(
      "sha256",
      Buffer.from(trimmed, "utf8"),
      Buffer.from("thibut-artist-studio", "utf8"),
      Buffer.from(purpose, "utf8"),
      32
    )
  );
}

// ---------------------------------------------------------------- the limits

export const SIGN_IN_CODE_DIGITS = 6;
export const SIGN_IN_CODE_TTL_MS = 10 * 60_000;
/** After this many wrong tries a code is dead, whatever is typed next. */
export const SIGN_IN_CODE_MAX_WRONG_TRIES = 5;

/**
 * Counted in the database (ArtistSignInAttempt), over one hour. Every request and every try
 * is written down FIRST and then counted with itself included, so the caps hold however
 * many arrive at the same moment (review of stage A2, M1). A count that cannot be made refuses.
 */
export const CODE_REQUESTS_PER_EMAIL_PER_HOUR = 5;
export const CODE_REQUESTS_PER_ADDRESS_PER_HOUR = 10;
export const CODE_TRIES_PER_EMAIL_PER_HOUR = 15;
export const CODE_TRIES_PER_ADDRESS_PER_HOUR = 30;
export const SIGN_IN_ATTEMPT_WINDOW_MS = 60 * 60_000;

/**
 * No new code while a live one was sent less than this long ago (review M3): asking again
 * and again neither floods the artist's inbox nor kills the code they are about to type.
 */
export const SIGN_IN_CODE_REISSUE_WAIT_MS = 60_000;

/**
 * After this many codes of one artist have been used up by wrong tries within the window,
 * sign-in for that artist is paused (review L2). The administrator is told and can clear it.
 */
export const SIGN_IN_LOCK_DEAD_CODES = 3;
export const SIGN_IN_LOCK_WINDOW_MS = 24 * 60 * 60_000;
export const SIGN_IN_LOCK_MS = 24 * 60 * 60_000;

/** Old sign-in rows are deleted a few at a time (review L4). */
export const SIGN_IN_ATTEMPT_KEEP_MS = 48 * 60 * 60_000;
export const SIGN_IN_DEAD_ROW_KEEP_MS = 30 * 24 * 60 * 60_000;
export const SIGN_IN_CLEANUP_BATCH = 100;

/** A session ends 30 days after sign-in whatever happens, and after 7 days without use. */
export const STUDIO_SESSION_ABSOLUTE_MS = 30 * 24 * 60 * 60_000;
export const STUDIO_SESSION_IDLE_MS = 7 * 24 * 60 * 60_000;
/** "Last used" is written at most this often, so reading a page is not a write every time. */
export const STUDIO_SESSION_TOUCH_MS = 5 * 60_000;

/**
 * Asking for a code takes at least this long whether or not the address is known, so the
 * time it takes says nothing. (The email itself is sent after the answer has gone out.)
 */
export const SIGN_IN_REQUEST_FLOOR_MS = 400;
/** Trying a code takes at least as long, whatever the answer (review L1). */
export const SIGN_IN_VERIFY_FLOOR_MS = 400;

// ---------------------------------------------------------------- email addresses

const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:".]{2,}$/;
export const STUDIO_EMAIL_MAX = 254;

/** The address as the studio stores and looks it up: trimmed, lower case. Null when it is not one. */
export function normaliseStudioEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length >= 3 && email.length <= STUDIO_EMAIL_MAX && EMAIL.test(email) ? email : null;
}

// ---------------------------------------------------------------- codes and tokens

/** Six digits from the operating system's random source ("042917"). */
export function newSignInCode(randomInt: (max: number) => number = (max) => crypto.randomInt(0, max)): string {
  return String(randomInt(10 ** SIGN_IN_CODE_DIGITS)).padStart(SIGN_IN_CODE_DIGITS, "0");
}

const CODE_SHAPE = /^[0-9]{6}$/;

/** What was typed, as a code: spaces and hyphens removed. Null unless exactly six digits remain. */
export function typedSignInCode(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 32) return null;
  const digits = value.replace(/[\s-]/g, "");
  return CODE_SHAPE.test(digits) ? digits : null;
}

/** What is stored for a code: a keyed hash of the code together with its own row id. */
export function hashSignInCode(key: Uint8Array, codeId: string, code: string): string {
  return crypto.createHmac("sha256", key).update(`code:${codeId}:${code}`).digest("hex");
}

/** A session token: 32 random bytes, written for a cookie. */
export function newSessionToken(randomBytes: (size: number) => Buffer = (size) => crypto.randomBytes(size)): string {
  return randomBytes(32).toString("base64url");
}

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

export function isSessionTokenShape(value: unknown): value is string {
  return typeof value === "string" && TOKEN_SHAPE.test(value);
}

/** What is stored for a session: a keyed hash of its token. The token itself is only in the cookie. */
export function hashSessionToken(key: Uint8Array, token: string): string {
  return crypto.createHmac("sha256", key).update(`session:${token}`).digest("hex");
}

/** Keyed hashes for the caps. Never the address itself. */
export function studioEmailHash(key: Uint8Array, email: string): string {
  return crypto.createHmac("sha256", key).update(`email:${email}`).digest("hex").slice(0, 40);
}

export function studioClientHash(key: Uint8Array, clientIp: string): string | null {
  const ip = typeof clientIp === "string" ? clientIp.trim() : "";
  if (ip.length === 0 || ip.length > 100) return null;
  return crypto.createHmac("sha256", key).update(`client:${ip}`).digest("hex").slice(0, 40);
}

/** True when both hex digests are the same, compared in constant time. */
export function sameDigest(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

// ---------------------------------------------------------------- the cookie

/**
 * The studio's own cookie. Never the admin's name ("tb_admin"), the admin's pending name, the
 * device-trust cookie or the guest cookie. On the live site it carries the `__Host-` prefix:
 * the browser then refuses it unless it is Secure, has Path=/ and no Domain.
 */
export function studioSessionCookieName(env: Env = process.env): string {
  return env.NODE_ENV === "production" ? "__Host-tb_artist" : "tb_artist";
}

export interface StudioCookieOptions {
  httpOnly: true;
  secure: boolean;
  /** Lax, so the link in the invitation email opens the studio already signed in. */
  sameSite: "lax";
  path: "/";
  maxAge: number;
  expires?: Date;
}

export function studioSessionCookieOptions(env: Env = process.env): StudioCookieOptions {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: Math.floor(STUDIO_SESSION_ABSOLUTE_MS / 1000),
  };
}

/** Removing the cookie: set again, empty and expired, with the same attributes. */
export function studioSessionCookieClearing(env: Env = process.env): { name: string; value: ""; options: StudioCookieOptions } {
  return {
    name: studioSessionCookieName(env),
    value: "",
    options: { ...studioSessionCookieOptions(env), maxAge: 0, expires: new Date(0) },
  };
}

// ---------------------------------------------------------------- a database without 0025

/**
 * Thrown by the store when the database client was generated before the studio's models
 * existed: the same as "the tables are not there". A class of its own, so a mistake in the
 * code (a plain TypeError) is never read as "no migration".
 */
export class StudioSchemaMissingError extends Error {
  constructor(model: string) {
    super(`${model} is not available in this database client`);
    this.name = "StudioSchemaMissingError";
  }
}

/** True only for "migration 0025 has not been applied here". Any other failure is a failure. */
export function isStudioSchemaMissing(error: unknown): boolean {
  if (error instanceof StudioSchemaMissingError) return true;
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : null;
  return code === "P2021" || code === "P2022";
}

// ---------------------------------------------------------------- addresses

export const STUDIO_PATH = "/studio";
export const STUDIO_SIGN_IN_PATH = `${STUDIO_PATH}/sign-in`;
export const STUDIO_PROFILE_PATH = `${STUDIO_PATH}/profile`;
export const STUDIO_WORKS_PATH = `${STUDIO_PATH}/works`;
export const STUDIO_ACCOUNT_PATH = `${STUDIO_PATH}/account`;

export type StudioLocale = "en" | "vi";

export function studioLocaleOr(value: unknown): StudioLocale {
  return value === "vi" ? "vi" : "en";
}

// ---------------------------------------------------------------- same-origin

/**
 * True when the request was sent by a page of this site (the same rule as the admin routes):
 * it names an Origin, and that Origin's host is the host the request was sent to. A request
 * without an Origin is refused. Every studio action and route that changes something asks this.
 */
export function sentFromThisSite(requestHeaders: { get(name: string): string | null }): boolean {
  const origin = requestHeaders.get("origin");
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
