/**
 * Use cases of signing in to the artist studio (stage A2, docs/PHASE2_PLAN.md). No database,
 * no email and no clock of their own: see the ports below, so every rule can be run in a
 * test. The rules themselves (limits, hashing, the cookie) are in studio.ts.
 *
 * What a caller can learn from the outside:
 *  - Asking for a code answers the same for every address, known or not, and takes the same
 *    time: the caller is never told whether an address has studio access.
 *  - Trying a code answers "that did not work" for every failure: unknown address, no code,
 *    wrong code, expired code, used code, dead code, suspended artist, cap reached.
 * Nothing here logs an address or a code.
 */
import {
  CODE_REQUESTS_PER_ADDRESS_PER_HOUR,
  CODE_REQUESTS_PER_EMAIL_PER_HOUR,
  CODE_TRIES_PER_ADDRESS_PER_HOUR,
  CODE_TRIES_PER_EMAIL_PER_HOUR,
  SIGN_IN_ATTEMPT_WINDOW_MS,
  SIGN_IN_CODE_MAX_WRONG_TRIES,
  SIGN_IN_CODE_TTL_MS,
  STUDIO_EMAIL_MISSING_TEXT,
  STUDIO_SECRET_MISSING_TEXT,
  STUDIO_SESSION_ABSOLUTE_MS,
  STUDIO_SESSION_IDLE_MS,
  STUDIO_SESSION_TOUCH_MS,
  deriveStudioKey,
  hashSessionToken,
  hashSignInCode,
  isSessionTokenShape,
  newSessionToken,
  newSignInCode,
  normaliseStudioEmail,
  sameDigest,
  studioClientHash,
  studioEmailHash,
  typedSignInCode,
  type StudioLocale,
} from "./studio";

export type StudioAccessStatus = "ACTIVE" | "SUSPENDED";

export interface StudioAccess {
  creatorId: string;
  email: string;
  status: StudioAccessStatus;
  locale: StudioLocale;
}

export type SignInAttemptKind = "REQUEST" | "VERIFY";

export interface StoredSignInCode {
  id: string;
  codeHash: string;
  failedTries: number;
  expiresAt: Date;
}

export interface StoredStudioSession {
  id: string;
  creatorId: string;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
}

/** Everything sign-in needs from the database. Every method throws when the database cannot answer. */
export interface StudioAuthStore {
  findAccessByEmail(email: string): Promise<StudioAccess | null>;
  findAccessByCreator(creatorId: string): Promise<StudioAccess | null>;
  countAttemptsByEmail(kind: SignInAttemptKind, emailHash: string, since: Date): Promise<number>;
  countAttemptsByClient(kind: SignInAttemptKind, clientHash: string, since: Date): Promise<number>;
  recordAttempt(attempt: { kind: SignInAttemptKind; emailHash: string; clientHash: string | null; at: Date }): Promise<void>;
  /** In one transaction: every earlier unused code of this artist is made dead, and the new one stored. */
  replaceCode(creatorId: string, code: { id: string; codeHash: string; createdAt: Date; expiresAt: Date }): Promise<void>;
  /** The artist's newest code that is neither used nor made dead, or null. */
  liveCode(creatorId: string): Promise<StoredSignInCode | null>;
  /** Adds one wrong try to a code and returns the new count. */
  addWrongTry(codeId: string): Promise<number>;
  /** Marks a code used if it is still unused and not dead. False when someone else got there first. */
  useCode(codeId: string, at: Date): Promise<boolean>;
  /** Makes every unused code of this artist dead. */
  killCodes(creatorId: string, at: Date): Promise<void>;
  createSession(session: { id: string; creatorId: string; tokenHash: string; createdAt: Date; expiresAt: Date }): Promise<void>;
  findSession(tokenHash: string): Promise<StoredStudioSession | null>;
  touchSession(sessionId: string, at: Date): Promise<void>;
  /** Ends one session, only if it belongs to this artist. */
  revokeSession(sessionId: string, creatorId: string, at: Date): Promise<void>;
  /** Ends every session of this artist. Returns how many were still open. */
  revokeAllSessions(creatorId: string, at: Date): Promise<number>;
  noteSignIn(creatorId: string, at: Date): Promise<void>;
}

export interface StudioAuthDeps {
  store: StudioAuthStore;
  /** The studio's usable secret, or null: the studio is closed. */
  secret: string | null;
  now: () => Date;
  newId: () => string;
  /** Overridable for tests; the defaults use the operating system's random source. */
  newCode?: () => string;
  newToken?: () => string;
}

// ---------------------------------------------------------------- asking for a code

export interface CodeDelivery {
  to: string;
  code: string;
  locale: StudioLocale;
  requestedAt: Date;
}

export type RequestCodeResult =
  /** The studio is closed on this deployment (no usable secret): nothing was read or stored. */
  | { closed: true; deliver: null }
  /**
   * The one answer for every address. `deliver` is set only when a code was really made; the
   * caller sends it AFTER answering, and shows the same sentence either way.
   */
  | { closed: false; deliver: CodeDelivery | null };

/**
 * "Send me a code". Counts the request against the caps first (a count that cannot be made
 * refuses), then, only for an address with ACTIVE studio access, makes a new code (earlier
 * ones die) and hands it back for sending. An unknown address stores nothing but the
 * counted attempt (a keyed hash).
 */
export async function requestSignInCode(
  deps: StudioAuthDeps,
  input: { email: unknown; clientIp: string }
): Promise<RequestCodeResult> {
  if (!deps.secret) return { closed: true, deliver: null };
  const none: RequestCodeResult = { closed: false, deliver: null };
  const email = normaliseStudioEmail(input.email);
  if (!email) return none;
  const now = deps.now();
  const emailHash = studioEmailHash(deriveStudioKey(deps.secret, "email-hash"), email);
  const clientHash = studioClientHash(deriveStudioKey(deps.secret, "client-hash"), input.clientIp);
  const since = new Date(now.getTime() - SIGN_IN_ATTEMPT_WINDOW_MS);
  try {
    const fromEmail = await deps.store.countAttemptsByEmail("REQUEST", emailHash, since);
    const fromClient = clientHash ? await deps.store.countAttemptsByClient("REQUEST", clientHash, since) : 0;
    // Counted before it is judged, so a flood keeps itself out.
    await deps.store.recordAttempt({ kind: "REQUEST", emailHash, clientHash, at: now });
    if (fromEmail >= CODE_REQUESTS_PER_EMAIL_PER_HOUR || fromClient >= CODE_REQUESTS_PER_ADDRESS_PER_HOUR) return none;
    const access = await deps.store.findAccessByEmail(email);
    if (!access || access.status !== "ACTIVE" || access.email !== email) return none;
    const code = (deps.newCode ?? newSignInCode)();
    const id = deps.newId();
    await deps.store.replaceCode(access.creatorId, {
      id,
      codeHash: hashSignInCode(deriveStudioKey(deps.secret, "sign-in-code"), id, code),
      createdAt: now,
      expiresAt: new Date(now.getTime() + SIGN_IN_CODE_TTL_MS),
    });
    return { closed: false, deliver: { to: access.email, code, locale: access.locale, requestedAt: now } };
  } catch {
    // Anything that could not be read, counted or stored: no code. The answer is the same.
    return none;
  }
}

// ---------------------------------------------------------------- trying a code

export type VerifyCodeResult =
  | { ok: true; token: string; sessionId: string; creatorId: string; expiresAt: Date }
  | { ok: false; closed: boolean };

/**
 * "Here is my code". One answer for every failure. A right code is used once (the write
 * that marks it used must win), the session the browser already had is ended (the session is
 * rotated on sign-in), and a new session is stored by the keyed hash of a fresh random token.
 */
export async function verifySignInCode(
  deps: StudioAuthDeps,
  input: { email: unknown; code: unknown; clientIp: string; currentToken?: string | null }
): Promise<VerifyCodeResult> {
  if (!deps.secret) return { ok: false, closed: true };
  const failed: VerifyCodeResult = { ok: false, closed: false };
  const email = normaliseStudioEmail(input.email);
  if (!email) return failed;
  const now = deps.now();
  const emailHash = studioEmailHash(deriveStudioKey(deps.secret, "email-hash"), email);
  const clientHash = studioClientHash(deriveStudioKey(deps.secret, "client-hash"), input.clientIp);
  const since = new Date(now.getTime() - SIGN_IN_ATTEMPT_WINDOW_MS);
  try {
    const fromEmail = await deps.store.countAttemptsByEmail("VERIFY", emailHash, since);
    const fromClient = clientHash ? await deps.store.countAttemptsByClient("VERIFY", clientHash, since) : 0;
    await deps.store.recordAttempt({ kind: "VERIFY", emailHash, clientHash, at: now });
    if (fromEmail >= CODE_TRIES_PER_EMAIL_PER_HOUR || fromClient >= CODE_TRIES_PER_ADDRESS_PER_HOUR) return failed;
    const code = typedSignInCode(input.code);
    if (!code) return failed;
    const access = await deps.store.findAccessByEmail(email);
    if (!access || access.status !== "ACTIVE" || access.email !== email) return failed;
    const live = await deps.store.liveCode(access.creatorId);
    if (!live || live.failedTries >= SIGN_IN_CODE_MAX_WRONG_TRIES || now.getTime() >= live.expiresAt.getTime()) return failed;
    const typed = hashSignInCode(deriveStudioKey(deps.secret, "sign-in-code"), live.id, code);
    if (!sameDigest(typed, live.codeHash)) {
      await deps.store.addWrongTry(live.id);
      return failed;
    }
    if (!(await deps.store.useCode(live.id, now))) return failed;
    const sessionKey = deriveStudioKey(deps.secret, "session-token");
    // The session this browser had, whoever's it was, ends with this sign-in.
    if (isSessionTokenShape(input.currentToken)) {
      const before = await deps.store.findSession(hashSessionToken(sessionKey, input.currentToken));
      if (before && before.revokedAt === null) await deps.store.revokeSession(before.id, before.creatorId, now);
    }
    const token = (deps.newToken ?? newSessionToken)();
    const sessionId = deps.newId();
    const expiresAt = new Date(now.getTime() + STUDIO_SESSION_ABSOLUTE_MS);
    await deps.store.createSession({
      id: sessionId,
      creatorId: access.creatorId,
      tokenHash: hashSessionToken(sessionKey, token),
      createdAt: now,
      expiresAt,
    });
    await deps.store.noteSignIn(access.creatorId, now).catch(() => undefined);
    return { ok: true, token, sessionId, creatorId: access.creatorId, expiresAt };
  } catch {
    return failed;
  }
}

// ---------------------------------------------------------------- who is signed in

export type StudioIdentity =
  /** No usable secret on this deployment: the studio does not exist here. */
  | { status: "closed" }
  | { status: "signed-out" }
  | { status: "signed-in"; creatorId: string; sessionId: string; email: string; locale: StudioLocale };

/**
 * Who, if anyone, this cookie signs in. The token alone is never enough: its session row
 * must exist, be unrevoked, be within 30 days of sign-in and within 7 days of its last use,
 * and the artist's studio access must be ACTIVE right now (so "suspend" works at once).
 * Anything unreadable is "signed out".
 */
export async function resolveStudioSession(deps: StudioAuthDeps, token: unknown): Promise<StudioIdentity> {
  if (!deps.secret) return { status: "closed" };
  if (!isSessionTokenShape(token)) return { status: "signed-out" };
  const now = deps.now();
  try {
    const session = await deps.store.findSession(hashSessionToken(deriveStudioKey(deps.secret, "session-token"), token));
    if (!session || session.revokedAt !== null) return { status: "signed-out" };
    if (now.getTime() >= session.expiresAt.getTime()) return { status: "signed-out" };
    if (now.getTime() - session.createdAt.getTime() >= STUDIO_SESSION_ABSOLUTE_MS) return { status: "signed-out" };
    if (now.getTime() - session.lastSeenAt.getTime() >= STUDIO_SESSION_IDLE_MS) return { status: "signed-out" };
    const access = await deps.store.findAccessByCreator(session.creatorId);
    if (!access || access.status !== "ACTIVE" || access.creatorId !== session.creatorId) return { status: "signed-out" };
    if (now.getTime() - session.lastSeenAt.getTime() >= STUDIO_SESSION_TOUCH_MS) {
      await deps.store.touchSession(session.id, now).catch(() => undefined);
    }
    return { status: "signed-in", creatorId: session.creatorId, sessionId: session.id, email: access.email, locale: access.locale };
  } catch {
    return { status: "signed-out" };
  }
}

// ---------------------------------------------------------------- what the administrator does

export interface StudioAdminStore extends StudioAuthStore {
  /** True when the artist exists and is one the admin manages. */
  artistExists(creatorId: string): Promise<boolean>;
  /**
   * True when the address is in use by anyone else: another artist's studio access, or any
   * User row at all (the administrator's is one; artists' own rows have no email).
   */
  emailInUse(email: string, exceptCreatorId: string): Promise<boolean>;
  /** Creates or updates the artist's access as ACTIVE with this address and counts one more invitation. */
  saveAccess(access: { creatorId: string; email: string; locale: StudioLocale; adminId: string; at: Date }): Promise<void>;
  suspendAccess(creatorId: string, at: Date): Promise<boolean>;
}

export interface StudioAdminDeps extends StudioAuthDeps {
  store: StudioAdminStore;
  /** True when the site can send email at all. */
  emailConfigured: boolean;
  /** Sends the invitation. Never throws; false when it was not sent. */
  sendInvitation(notice: { to: string; locale: StudioLocale }): Promise<boolean>;
}

export type StudioAdminResult = { ok: true; message: string } | { ok: false; message: string };

export const INVITE_EMAIL_INVALID = "Type the artist’s email address, for example name@example.com.";
export const INVITE_EMAIL_IN_USE =
  "That email address already belongs to someone else on this site (another artist’s studio access, or an account). Use an address that is the artist’s own.";
export const INVITE_ARTIST_MISSING = "Artist not found.";

/**
 * "Invite to the studio" and "Resend invitation": gives one artist studio access with this
 * address and emails the invitation in their language. Changing the address of an artist who
 * already has access ends all their sessions and kills their codes at once. Nothing is
 * created for anyone who is not already an artist in admin.
 */
export async function inviteArtistToStudio(
  deps: StudioAdminDeps,
  input: { artistId: string; email: unknown; locale: StudioLocale; adminId: string }
): Promise<StudioAdminResult> {
  if (!deps.secret) return { ok: false, message: STUDIO_SECRET_MISSING_TEXT };
  if (!deps.emailConfigured) return { ok: false, message: STUDIO_EMAIL_MISSING_TEXT };
  const email = normaliseStudioEmail(input.email);
  if (!email) return { ok: false, message: INVITE_EMAIL_INVALID };
  if (!(await deps.store.artistExists(input.artistId))) return { ok: false, message: INVITE_ARTIST_MISSING };
  if (await deps.store.emailInUse(email, input.artistId)) return { ok: false, message: INVITE_EMAIL_IN_USE };
  const now = deps.now();
  const before = await deps.store.findAccessByCreator(input.artistId);
  await deps.store.saveAccess({ creatorId: input.artistId, email, locale: input.locale, adminId: input.adminId, at: now });
  if (before && before.email !== email) {
    // A different person may read the new address: nothing signed in with the old one survives.
    await deps.store.revokeAllSessions(input.artistId, now);
    await deps.store.killCodes(input.artistId, now);
  }
  const sent = await deps.sendInvitation({ to: email, locale: input.locale });
  return {
    ok: true,
    message: sent
      ? `Studio access is on and the invitation was emailed to ${email}. The artist signs in at /studio with a one-time code sent to that address.`
      : `Studio access is on for ${email}, but the invitation email could not be sent. Press “Resend invitation”, or tell the artist to open /studio and ask for a code.`,
  };
}

/** "Suspend studio access": at once. Every session ends and every unused code dies. */
export async function suspendStudioAccess(deps: StudioAdminDeps, artistId: string): Promise<StudioAdminResult> {
  const now = deps.now();
  const had = await deps.store.suspendAccess(artistId, now);
  if (!had) return { ok: false, message: "This artist has no studio access to suspend." };
  const ended = await deps.store.revokeAllSessions(artistId, now);
  await deps.store.killCodes(artistId, now);
  return {
    ok: true,
    message: `Studio access is suspended. ${ended === 0 ? "No session was open." : ended === 1 ? "1 open session was ended." : `${ended} open sessions were ended.`} The artist cannot sign in until you invite them again.`,
  };
}
