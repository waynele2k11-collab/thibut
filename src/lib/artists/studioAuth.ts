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
 *
 * Under load (review of stage A2, M1): every request and try is written down before it is
 * counted, and a code's try is taken in one statement before the comparison, so the caps and
 * the five tries hold however many requests arrive together.
 */
import {
  CODE_REQUESTS_PER_ADDRESS_PER_HOUR,
  CODE_REQUESTS_PER_EMAIL_PER_HOUR,
  CODE_TRIES_PER_ADDRESS_PER_HOUR,
  CODE_TRIES_PER_EMAIL_PER_HOUR,
  SIGN_IN_ATTEMPT_KEEP_MS,
  SIGN_IN_ATTEMPT_WINDOW_MS,
  SIGN_IN_CLEANUP_BATCH,
  SIGN_IN_CODE_REISSUE_WAIT_MS,
  SIGN_IN_CODE_TTL_MS,
  SIGN_IN_DEAD_ROW_KEEP_MS,
  SIGN_IN_LOCK_DEAD_CODES,
  SIGN_IN_LOCK_MS,
  SIGN_IN_LOCK_WINDOW_MS,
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
  /** Sign-in is paused until then (too many codes used up by wrong tries), or null. */
  lockedUntil?: Date | null;
  /** When the administrator last cleared such a pause, or null. */
  lockClearedAt?: Date | null;
}

export type SignInAttemptKind = "REQUEST" | "VERIFY";

export interface StoredSignInCode {
  id: string;
  codeHash: string;
  /** Tries taken against this code, right or wrong: a try is counted BEFORE it is compared. */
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

/**
 * Everything sign-in needs from the database. Every method throws when the database cannot
 * answer. The methods that decide something (issueCode, reserveTry, useCode, lockSignIn) do
 * it in ONE statement or one serialised transaction, so many requests at the same moment
 * are decided one after the other and never all at once (review of stage A2, M1).
 */
export interface StudioAuthStore {
  findAccessByEmail(email: string): Promise<StudioAccess | null>;
  findAccessByCreator(creatorId: string): Promise<StudioAccess | null>;
  /** Writes one request or try down. Called BEFORE the counts below, which then include it. */
  recordAttempt(attempt: { kind: SignInAttemptKind; emailHash: string; clientHash: string | null; at: Date }): Promise<void>;
  countAttemptsByEmail(kind: SignInAttemptKind, emailHash: string, since: Date): Promise<number>;
  countAttemptsByClient(kind: SignInAttemptKind, clientHash: string, since: Date): Promise<number>;
  /**
   * In one transaction that takes this artist's turn: unless a live, untried-out code of
   * theirs was made after `notIfIssuedAfter`, every earlier unused code is made dead and the
   * new one stored. True when the new code was stored; false when nothing changed.
   */
  issueCode(
    creatorId: string,
    code: { id: string; codeHash: string; createdAt: Date; expiresAt: Date },
    notIfIssuedAfter: Date
  ): Promise<boolean>;
  /** The artist's newest code that is neither used nor made dead, or null. */
  liveCode(creatorId: string): Promise<StoredSignInCode | null>;
  /**
   * Takes one of a code's five tries, in one statement: true only when the code is unused,
   * not dead, not expired at `now` and had a try left. The comparison happens after this.
   */
  reserveTry(codeId: string, now: Date): Promise<boolean>;
  /** Marks a code used if it is still unused and not dead. False when someone else got there first. */
  useCode(codeId: string, at: Date): Promise<boolean>;
  /** Makes every unused code of this artist dead. */
  killCodes(creatorId: string, at: Date): Promise<void>;
  /** How many of the artist's codes made since `since` were used up by tries without ever being right. */
  countCodesKilledByTries(creatorId: string, since: Date): Promise<number>;
  /** Pauses the artist's sign-in until `until`, in one statement. True only for the call that set the pause. */
  lockSignIn(creatorId: string, until: Date, at: Date): Promise<boolean>;
  createSession(session: { id: string; creatorId: string; tokenHash: string; createdAt: Date; expiresAt: Date }): Promise<void>;
  findSession(tokenHash: string): Promise<StoredStudioSession | null>;
  touchSession(sessionId: string, at: Date): Promise<void>;
  /** Ends one session, only if it belongs to this artist. */
  revokeSession(sessionId: string, creatorId: string, at: Date): Promise<void>;
  /** Ends every session of this artist. Returns how many were still open. */
  revokeAllSessions(creatorId: string, at: Date): Promise<number>;
  noteSignIn(creatorId: string, at: Date): Promise<void>;
  /**
   * Deletes old rows, at most `limit` of each kind: requests and tries made before
   * `attemptsBefore`; codes made before `deadBefore`; sessions that ended (revoked or
   * expired) before `deadBefore`. Returns how many of each went.
   */
  deleteOldSignInRows(cut: { attemptsBefore: Date; deadBefore: Date; limit: number }): Promise<{ attempts: number; codes: number; sessions: number }>;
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

/** An id no row has: asked for when there is nobody, so every address costs the same calls. */
const NOBODY = "";

function mayTrySignIn(access: StudioAccess | null, email: string, now: Date): access is StudioAccess {
  if (!access || access.status !== "ACTIVE" || access.email !== email) return false;
  return !(access.lockedUntil && access.lockedUntil.getTime() > now.getTime());
}

/**
 * Writes this request or try down, then counts it with all the others of the last hour.
 * True when either count is over its cap. Written first and counted second: of many that
 * arrive together, the n-th to be written always sees at least n rows, so no more than the
 * cap can pass, whatever their timing.
 */
async function overCap(
  store: StudioAuthStore,
  kind: SignInAttemptKind,
  hashes: { emailHash: string; clientHash: string | null },
  now: Date,
  caps: { perEmail: number; perClient: number }
): Promise<boolean> {
  const since = new Date(now.getTime() - SIGN_IN_ATTEMPT_WINDOW_MS);
  await store.recordAttempt({ kind, emailHash: hashes.emailHash, clientHash: hashes.clientHash, at: now });
  const fromEmail = await store.countAttemptsByEmail(kind, hashes.emailHash, since);
  const fromClient = hashes.clientHash ? await store.countAttemptsByClient(kind, hashes.clientHash, since) : 0;
  return fromEmail > caps.perEmail || fromClient > caps.perClient;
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
 * "Send me a code". The request is written down and counted against the caps first (a count
 * that cannot be made refuses). A request over a cap changes nothing: above all it does not
 * kill a code the artist is about to type. Only for an address with ACTIVE studio access
 * whose sign-in is not paused is a new code made, and not when a live one was sent less than
 * a minute ago. An unknown address stores nothing but the counted request (a keyed hash).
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
  try {
    const refused = await overCap(deps.store, "REQUEST", { emailHash, clientHash }, now, {
      perEmail: CODE_REQUESTS_PER_EMAIL_PER_HOUR,
      perClient: CODE_REQUESTS_PER_ADDRESS_PER_HOUR,
    });
    if (refused) return none;
    const access = await deps.store.findAccessByEmail(email);
    if (!mayTrySignIn(access, email, now)) return none;
    const code = (deps.newCode ?? newSignInCode)();
    const id = deps.newId();
    const issued = await deps.store.issueCode(
      access.creatorId,
      {
        id,
        codeHash: hashSignInCode(deriveStudioKey(deps.secret, "sign-in-code"), id, code),
        createdAt: now,
        expiresAt: new Date(now.getTime() + SIGN_IN_CODE_TTL_MS),
      },
      new Date(now.getTime() - SIGN_IN_CODE_REISSUE_WAIT_MS)
    );
    // A live code went out less than a minute ago: it stays the one that works, and nothing is sent.
    if (!issued) return none;
    return { closed: false, deliver: { to: access.email, code, locale: access.locale, requestedAt: now } };
  } catch {
    // Anything that could not be read, counted or stored: no code. The answer is the same.
    return none;
  }
}

// ---------------------------------------------------------------- trying a code

/** Set on a failed try that paused the artist's sign-in: the caller tells the administrator, once. */
export interface SignInLockNotice {
  creatorId: string;
  until: Date;
}

export type VerifyCodeResult =
  | { ok: true; token: string; sessionId: string; creatorId: string; expiresAt: Date }
  | { ok: false; closed: boolean; lock?: SignInLockNotice };

/**
 * "Here is my code". One answer for every failure. The try is written down and counted
 * first; then one of the code's five tries is TAKEN in a single statement before anything
 * is compared, so no number of guesses sent together gets more than five comparisons. A
 * right code is used once (the write that marks it used must win), the session the browser
 * already had is ended (the session is rotated on sign-in), and a new session is stored by
 * the keyed hash of a fresh random token. A wrong try that leaves the artist with three
 * codes used up within a day pauses their sign-in.
 *
 * A known and an unknown address cost the same store calls up to the comparison.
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
  try {
    const refused = await overCap(deps.store, "VERIFY", { emailHash, clientHash }, now, {
      perEmail: CODE_TRIES_PER_EMAIL_PER_HOUR,
      perClient: CODE_TRIES_PER_ADDRESS_PER_HOUR,
    });
    if (refused) return failed;
    const code = typedSignInCode(input.code);
    if (!code) return failed;
    const found = await deps.store.findAccessByEmail(email);
    const access = mayTrySignIn(found, email, now) ? found : null;
    const live = await deps.store.liveCode(access ? access.creatorId : NOBODY);
    // One try is taken here, atomically, whether the code typed is right or wrong.
    const reserved = await deps.store.reserveTry(live ? live.id : NOBODY, now);
    if (!access || !live || !reserved) return failed;
    const typed = hashSignInCode(deriveStudioKey(deps.secret, "sign-in-code"), live.id, code);
    if (!sameDigest(typed, live.codeHash)) {
      const lock = await pauseAfterDeadCodes(deps.store, access, now);
      return lock ? { ...failed, lock } : failed;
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

/**
 * After a wrong try: when three codes of this artist have been used up by tries since the
 * last day began (or since the administrator last cleared a pause), sign-in is paused for a
 * day and the waiting codes die. Returns the notice only for the try that set the pause.
 */
async function pauseAfterDeadCodes(store: StudioAuthStore, access: StudioAccess, now: Date): Promise<SignInLockNotice | null> {
  const windowStart = now.getTime() - SIGN_IN_LOCK_WINDOW_MS;
  const since = new Date(Math.max(windowStart, access.lockClearedAt ? access.lockClearedAt.getTime() : 0));
  const dead = await store.countCodesKilledByTries(access.creatorId, since);
  if (dead < SIGN_IN_LOCK_DEAD_CODES) return null;
  const until = new Date(now.getTime() + SIGN_IN_LOCK_MS);
  if (!(await store.lockSignIn(access.creatorId, until, now))) return null;
  await store.killCodes(access.creatorId, now).catch(() => undefined);
  return { creatorId: access.creatorId, until };
}

/**
 * Housekeeping, a bounded batch at a time: requests and tries older than two days, and codes
 * and ended sessions older than thirty. Never throws; the counts are for the administrator.
 */
export async function cleanUpSignInRows(
  deps: Pick<StudioAuthDeps, "store" | "now">,
  limit: number = SIGN_IN_CLEANUP_BATCH
): Promise<{ attempts: number; codes: number; sessions: number }> {
  const now = deps.now().getTime();
  try {
    return await deps.store.deleteOldSignInRows({
      attemptsBefore: new Date(now - SIGN_IN_ATTEMPT_KEEP_MS),
      deadBefore: new Date(now - SIGN_IN_DEAD_ROW_KEEP_MS),
      limit: Math.max(1, Math.min(limit, 1000)),
    });
  } catch {
    return { attempts: 0, codes: 0, sessions: 0 };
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
  /** Ends a pause of the artist's sign-in and notes when. True when there was one to end. */
  clearSignInLock(creatorId: string, at: Date): Promise<boolean>;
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
    // A different person may read the new address: nothing signed in with the old one survives,
    // and a pause earned by guesses at the old address does not follow the artist to the new one.
    await deps.store.revokeAllSessions(input.artistId, now);
    await deps.store.killCodes(input.artistId, now);
    await deps.store.clearSignInLock(input.artistId, now);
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

/**
 * "Clear lock": ends the pause that three used-up codes put on an artist's sign-in. The
 * codes that were used up are not counted again afterwards.
 */
export async function clearStudioSignInLock(deps: Pick<StudioAdminDeps, "store" | "now">, artistId: string): Promise<StudioAdminResult> {
  const cleared = await deps.store.clearSignInLock(artistId, deps.now());
  return cleared
    ? { ok: true, message: "The pause is cleared. The artist can ask for a sign-in code again." }
    : { ok: false, message: "This artist’s sign-in is not paused." };
}
