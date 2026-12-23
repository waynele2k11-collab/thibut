/**
 * Stage A2 of the artist area (docs/PHASE2_PLAN.md): artist accounts, sign-in by one-time
 * email code, the studio shell, profile changes that wait for the administrator, and the
 * agreement. This is the first time anyone other than the founder signs in to the site, so
 * most of this file is about what a signed-in artist can NOT do. Nothing here touches a
 * network or a database: the clock, the email and the store are injected.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { en } from "@/i18n/en";
import { vi } from "@/i18n/vi";
import { adminPendingCookieName, adminSessionCookieName } from "@/lib/auth/admin-cookies";
import { ARTIST_PICTURE_FOLDER as PICTURE_FOLDER_NAME, ARTIST_PICTURE_MAX_BYTES, artistUserData, confirmationSource } from "@/lib/artists/artist";
import {
  ADMIN_PROPOSAL_WORDS,
  CHANGE_NOT_WAITING,
  CHANGE_REPLACED_SINCE_REVIEW,
  CHANGE_VERSION_FIELD,
  PROFILE_PROPOSAL_KEYS,
  approveProfileChange,
  declineProfileChange,
  parseProfileProposal,
  profileChangeVersion,
  proposalFields,
  proposalOf,
  proposeProfilePicture,
  submitProfileChange,
  withdrawProfileChange,
  type ApprovedProfile,
  type ProfileChangeDeps,
  type ProfileChangeStore,
  type ProfileProposal,
  type StoredProfileChange,
  type StudioProfileWords,
} from "@/lib/artists/profileChange";
import {
  CODE_REQUESTS_PER_ADDRESS_PER_HOUR,
  CODE_REQUESTS_PER_EMAIL_PER_HOUR,
  CODE_TRIES_PER_EMAIL_PER_HOUR,
  OTHER_SECRET_ENVS,
  SIGN_IN_ATTEMPT_KEEP_MS,
  SIGN_IN_CODE_MAX_WRONG_TRIES,
  SIGN_IN_CODE_REISSUE_WAIT_MS,
  SIGN_IN_CODE_TTL_MS,
  SIGN_IN_DEAD_ROW_KEEP_MS,
  SIGN_IN_LOCK_DEAD_CODES,
  SIGN_IN_LOCK_MS,
  SIGN_IN_REQUEST_FLOOR_MS,
  SIGN_IN_VERIFY_FLOOR_MS,
  STUDIO_MIGRATION_TEXT,
  STUDIO_SECRET_ENV,
  STUDIO_SECRET_MISSING_TEXT,
  STUDIO_SESSION_ABSOLUTE_MS,
  STUDIO_SESSION_IDLE_MS,
  StudioSchemaMissingError,
  deriveStudioKey,
  hashSessionToken,
  isSessionTokenShape,
  isStudioConfigured,
  isStudioSchemaMissing,
  newSessionToken,
  newSignInCode,
  normaliseStudioEmail,
  otherSecretEnvNames,
  sentFromThisSite,
  studioSecret,
  studioSessionCookieClearing,
  studioSessionCookieName,
  studioSessionCookieOptions,
  typedSignInCode,
} from "@/lib/artists/studio";
import {
  AGREEMENT_RECORD,
  agreementHash,
  agreementSentences,
  agreementShown,
  agreementVersion,
} from "@/lib/artists/studioAgreement";
import {
  INVITE_EMAIL_IN_USE,
  INVITE_EMAIL_INVALID,
  cleanUpSignInRows,
  clearStudioSignInLock,
  inviteArtistToStudio,
  requestSignInCode,
  resolveStudioSession,
  suspendStudioAccess,
  verifySignInCode,
  type StoredSignInCode,
  type StoredStudioSession,
  type StudioAccess,
  type StudioAdminDeps,
  type StudioAdminStore,
} from "@/lib/artists/studioAuth";
import { STUDIO_LOCK_NOTICE_SUBJECT, studioEmailHtml, studioEmailParts, studioEmailPlain, studioLockNoticeText } from "@/lib/artists/studioEmails";
import { textFields } from "@/lib/artists/studioForms";
import { ANON_SESSION_COOKIE, DEVICE_TRUST_COOKIE } from "@/lib/security/tokens";

const ROOT = process.cwd();
const read = (file: string): string => fs.readFileSync(path.join(ROOT, file), "utf8");
const withoutComments = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const SECRET = "s".repeat(20) + "0123456789abcdefghij";
const T0 = new Date("2026-12-20T10:00:00.000Z");
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

// ── An in-memory store that behaves like the tables ──────────────────────────

interface CodeRow extends StoredSignInCode {
  creatorId: string;
  usedAt: Date | null;
  invalidatedAt: Date | null;
  createdAt: Date;
}
interface SessionRow extends StoredStudioSession {
  tokenHash: string;
}

/**
 * `latencyMs` gives every store call a random wait before it runs, as a real database has.
 * What a call then does is one uninterrupted step, which is what the real store's single
 * statements (and its one serialised transaction) are. So calls that are sent together
 * interleave between steps, exactly where a real race happens.
 */
function world(start: Date = T0, options: { latencyMs?: number } = {}) {
  let now = start.getTime();
  let ids = 0;
  const latency = options.latencyMs ?? 0;
  const access = new Map<string, StudioAccess>();
  const users = new Set<string>(["founder@thibut.com"]);
  const artists = new Set<string>(["artist-a", "artist-b"]);
  const codes: CodeRow[] = [];
  const sessions: SessionRow[] = [];
  const attempts: Array<{ kind: string; emailHash: string; clientHash: string | null; at: Date }> = [];
  const invitations: Array<{ to: string; locale: string }> = [];
  const lastSignIn = new Map<string, Date>();
  /** Every store call by name, in the order it ran. */
  const calls: string[] = [];
  let broken = false;
  const step = async (name: string) => {
    if (latency > 0) await new Promise((resolve) => setTimeout(resolve, Math.random() * latency));
    calls.push(name);
    if (broken) throw new Error("database is down");
  };
  const store: StudioAdminStore = {
    async findAccessByEmail(email) {
      await step("findAccessByEmail");
      return [...access.values()].find((row) => row.email === email) ?? null;
    },
    async findAccessByCreator(creatorId) {
      await step("findAccessByCreator");
      return access.get(creatorId) ?? null;
    },
    async recordAttempt(attempt) {
      await step("recordAttempt");
      attempts.push(attempt);
    },
    async countAttemptsByEmail(kind, emailHash, since) {
      await step("countAttemptsByEmail");
      return attempts.filter((row) => row.kind === kind && row.emailHash === emailHash && row.at >= since).length;
    },
    async countAttemptsByClient(kind, clientHash, since) {
      await step("countAttemptsByClient");
      return attempts.filter((row) => row.kind === kind && row.clientHash === clientHash && row.at >= since).length;
    },
    async issueCode(creatorId, code, notIfIssuedAfter) {
      await step("issueCode");
      if (access.get(creatorId)?.status !== "ACTIVE") return false;
      const recent = codes.some(
        (row) =>
          row.creatorId === creatorId &&
          !row.usedAt &&
          !row.invalidatedAt &&
          row.failedTries < SIGN_IN_CODE_MAX_WRONG_TRIES &&
          row.createdAt > notIfIssuedAfter &&
          row.expiresAt > code.createdAt
      );
      if (recent) return false;
      for (const row of codes) if (row.creatorId === creatorId && !row.usedAt && !row.invalidatedAt) row.invalidatedAt = code.createdAt;
      codes.push({ ...code, creatorId, failedTries: 0, usedAt: null, invalidatedAt: null });
      return true;
    },
    async liveCode(creatorId) {
      await step("liveCode");
      const live = codes.filter((row) => row.creatorId === creatorId && !row.usedAt && !row.invalidatedAt);
      const newest = live[live.length - 1];
      // A copy, as a database read is: what the caller holds does not change under it.
      return newest ? { id: newest.id, codeHash: newest.codeHash, failedTries: newest.failedTries, expiresAt: newest.expiresAt } : null;
    },
    async reserveTry(codeId, at) {
      await step("reserveTry");
      const row = codes.find((code) => code.id === codeId);
      if (!row || row.usedAt || row.invalidatedAt || row.failedTries >= SIGN_IN_CODE_MAX_WRONG_TRIES || row.expiresAt <= at) return false;
      row.failedTries += 1;
      return true;
    },
    async useCode(codeId, at) {
      await step("useCode");
      const row = codes.find((code) => code.id === codeId);
      if (!row || row.usedAt || row.invalidatedAt) return false;
      row.usedAt = at;
      return true;
    },
    async killCodes(creatorId, at) {
      await step("killCodes");
      for (const row of codes) if (row.creatorId === creatorId && !row.usedAt && !row.invalidatedAt) row.invalidatedAt = at;
    },
    async countCodesKilledByTries(creatorId, since) {
      await step("countCodesKilledByTries");
      return codes.filter(
        (row) => row.creatorId === creatorId && !row.usedAt && row.failedTries >= SIGN_IN_CODE_MAX_WRONG_TRIES && row.createdAt >= since
      ).length;
    },
    async lockSignIn(creatorId, until, at) {
      await step("lockSignIn");
      const row = access.get(creatorId);
      if (!row || (row.lockedUntil && row.lockedUntil > at)) return false;
      access.set(creatorId, { ...row, lockedUntil: until });
      return true;
    },
    async createSession(session) {
      await step("createSession");
      sessions.push({ ...session, lastSeenAt: session.createdAt, revokedAt: null });
    },
    async findSession(tokenHash) {
      await step("findSession");
      return sessions.find((row) => row.tokenHash === tokenHash) ?? null;
    },
    async touchSession(sessionId, at) {
      const row = sessions.find((session) => session.id === sessionId);
      if (row) row.lastSeenAt = at;
    },
    async revokeSession(sessionId, creatorId, at) {
      const row = sessions.find((session) => session.id === sessionId && session.creatorId === creatorId);
      if (row && !row.revokedAt) row.revokedAt = at;
    },
    async revokeAllSessions(creatorId, at) {
      const open = sessions.filter((row) => row.creatorId === creatorId && !row.revokedAt);
      for (const row of open) row.revokedAt = at;
      return open.length;
    },
    async noteSignIn(creatorId, at) {
      lastSignIn.set(creatorId, at);
    },
    async deleteOldSignInRows(cut) {
      await step("deleteOldSignInRows");
      const take = <T,>(rows: T[], old: (row: T) => boolean): number => {
        let gone = 0;
        for (let index = rows.length - 1; index >= 0 && gone < cut.limit; index -= 1) {
          if (old(rows[index])) {
            rows.splice(index, 1);
            gone += 1;
          }
        }
        return gone;
      };
      return {
        attempts: take(attempts, (row) => row.at < cut.attemptsBefore),
        codes: take(codes, (row) => row.createdAt < cut.deadBefore),
        sessions: take(sessions, (row) => (row.revokedAt !== null && row.revokedAt < cut.deadBefore) || row.expiresAt < cut.deadBefore),
      };
    },
    async artistExists(creatorId) {
      return artists.has(creatorId);
    },
    async emailInUse(email, exceptCreatorId) {
      return users.has(email) || [...access.values()].some((row) => row.email === email && row.creatorId !== exceptCreatorId);
    },
    async saveAccess(row) {
      const before = access.get(row.creatorId);
      const kept = before && (before.lockedUntil || before.lockClearedAt) ? { lockedUntil: before.lockedUntil, lockClearedAt: before.lockClearedAt } : {};
      access.set(row.creatorId, { creatorId: row.creatorId, email: row.email, status: "ACTIVE", locale: row.locale, ...kept });
    },
    async suspendAccess(creatorId) {
      const row = access.get(creatorId);
      if (!row) return false;
      access.set(creatorId, { ...row, status: "SUSPENDED" });
      return true;
    },
    async clearSignInLock(creatorId, at) {
      const row = access.get(creatorId);
      if (!row || !row.lockedUntil) return false;
      access.set(creatorId, { ...row, lockedUntil: null, lockClearedAt: at });
      return true;
    },
  };
  const made: string[] = [];
  const deps: StudioAdminDeps = {
    store,
    secret: SECRET,
    now: () => new Date(now),
    newId: () => `id-${(ids += 1)}`,
    newCode: () => {
      const code = String(100000 + made.length * 7919).slice(0, 6);
      made.push(code);
      return code;
    },
    emailConfigured: true,
    async sendInvitation(notice) {
      invitations.push(notice);
      return true;
    },
  };
  access.set("artist-a", { creatorId: "artist-a", email: "lan@example.com", status: "ACTIVE", locale: "vi" });
  return {
    deps,
    store,
    access,
    codes,
    sessions,
    attempts,
    invitations,
    lastSignIn,
    made,
    calls,
    advance: (ms: number) => void (now += ms),
    breakDatabase: (value: boolean) => void (broken = value),
  };
}

type World = ReturnType<typeof world>;

async function signIn(w: World, email = "lan@example.com", clientIp = "203.0.113.5", currentToken: string | null = null) {
  const asked = await requestSignInCode(w.deps, { email, clientIp });
  assert.equal(asked.closed, false);
  assert.ok(asked.deliver, "a code was made");
  const result = await verifySignInCode(w.deps, { email, code: asked.deliver!.code, clientIp, currentToken });
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("unreachable");
  return result;
}

// ── The secret, the code, the token, the cookie ──────────────────────────────

test("the studio's secret: its own optional variable, never a short, example or shared value", () => {
  assert.equal(STUDIO_SECRET_ENV, "ARTIST_SESSION_SECRET");
  assert.equal(studioSecret({}), null);
  assert.equal(studioSecret({ ARTIST_SESSION_SECRET: "short" }), null);
  assert.equal(studioSecret({ ARTIST_SESSION_SECRET: "replace-with-32-plus-char-random-artist-session-secret" }), null);
  assert.equal(studioSecret({ ARTIST_SESSION_SECRET: SECRET }), SECRET);
  assert.equal(isStudioConfigured({ ARTIST_SESSION_SECRET: SECRET }), true);
  // Never shared with any other secret of the site: the admin's above all.
  assert.ok(OTHER_SECRET_ENVS.includes("ADMIN_SESSION_SECRET"));
  for (const name of OTHER_SECRET_ENVS) {
    assert.equal(studioSecret({ ARTIST_SESSION_SECRET: SECRET, [name]: SECRET }), null, name);
    assert.equal(studioSecret({ ARTIST_SESSION_SECRET: SECRET, [name]: `${SECRET}-other` }), SECRET, name);
  }
  // Nor with ANY other variable whose name says it holds a secret, a key or a token (review
  // of stage A2, L6); a variable that is not one may hold anything.
  for (const name of ["STRIPE_WEBHOOK_SECRET", "INNGEST_SIGNING_KEY", "RESEND_API_KEY", "BLOB_READ_WRITE_TOKEN", "STRIPE_SECRET_KEY", "some_other_token"]) {
    assert.equal(studioSecret({ ARTIST_SESSION_SECRET: SECRET, [name]: ` ${SECRET} ` }), null, name);
    assert.equal(studioSecret({ ARTIST_SESSION_SECRET: SECRET, [name]: `${SECRET}-other` }), SECRET, name);
  }
  assert.equal(studioSecret({ ARTIST_SESSION_SECRET: SECRET, NEXT_PUBLIC_APP_URL: SECRET }), SECRET);
  // Names only, never values, and never the studio's own.
  const names = otherSecretEnvNames({ ARTIST_SESSION_SECRET: SECRET, RESEND_API_KEY: "k", EMPTY_KEY: "  ", NODE_ENV: "test" });
  assert.deepEqual(names, ["RESEND_API_KEY"]);
  assert.match(STUDIO_SECRET_MISSING_TEXT, /the same as another secret, key or token/);
  assert.equal(STUDIO_SECRET_MISSING_TEXT.includes(SECRET), false);
  // Each purpose has its own key, and none is the secret itself.
  const keys = (["sign-in-code", "session-token", "email-hash", "client-hash"] as const).map((purpose) => deriveStudioKey(SECRET, purpose).toString("hex"));
  assert.equal(new Set(keys).size, 4);
  assert.equal(keys.includes(Buffer.from(SECRET).toString("hex")), false);
  // The site starts without it: it is not among the variables that stop a start.
  assert.equal(read("src/lib/env.ts").includes("ARTIST_SESSION_SECRET"), false);
  assert.match(read(".env.example"), /^ARTIST_SESSION_SECRET=""$/m);
  assert.match(STUDIO_SECRET_MISSING_TEXT, /ARTIST_SESSION_SECRET/);
  // The studio's code never reads another secret, and nothing else reads the studio's.
  const studioSource = withoutComments(read("src/lib/artists/studio.ts"));
  assert.equal(/process\.env\.(ADMIN_SESSION_SECRET|DEVICE_TRUST_SECRET|ANON_SESSION_SECRET)/.test(studioSource), false);
});

test("codes and tokens: six digits from the system's random source, 32 random bytes, typed codes cleaned", () => {
  assert.equal(newSignInCode(() => 42), "000042");
  assert.equal(newSignInCode(() => 999999), "999999");
  for (let round = 0; round < 50; round += 1) assert.match(newSignInCode(), /^[0-9]{6}$/);
  assert.match(read("src/lib/artists/studio.ts"), /crypto\.randomInt\(0, max\)/);
  assert.equal(/Math\.random/.test(read("src/lib/artists/studio.ts") + read("src/lib/artists/studioAuth.ts")), false);
  assert.equal(typedSignInCode(" 123 456 "), "123456");
  assert.equal(typedSignInCode("123-456"), "123456");
  for (const bad of ["12345", "1234567", "12345a", "", null, 123456, "１２３４５６", "1".repeat(40)]) assert.equal(typedSignInCode(bad), null);
  const token = newSessionToken();
  assert.equal(isSessionTokenShape(token), true);
  assert.notEqual(newSessionToken(), token);
  for (const bad of ["", "short", `${token}x`, null, 5, `${token.slice(0, 42)}.`]) assert.equal(isSessionTokenShape(bad), false);
  assert.equal(normaliseStudioEmail("  Lan@Example.COM "), "lan@example.com");
  for (const bad of ["lan", "lan@", "@example.com", "lan@example", "a b@example.com", "lan@example.com,x@y.zz", null, 7]) {
    assert.equal(normaliseStudioEmail(bad), null);
  }
});

test("the studio cookie: its own name, httpOnly, Secure, SameSite=Lax, path /, 30 days", () => {
  const live = { NODE_ENV: "production" };
  assert.equal(studioSessionCookieName(live), "__Host-tb_artist");
  assert.equal(studioSessionCookieName({ NODE_ENV: "test" }), "tb_artist");
  const options = studioSessionCookieOptions(live);
  assert.deepEqual(options, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 30 * 24 * 60 * 60 });
  assert.equal("domain" in options, false);
  const clearing = studioSessionCookieClearing(live);
  assert.equal(clearing.value, "");
  assert.equal(clearing.options.maxAge, 0);
  assert.equal(clearing.name, "__Host-tb_artist");
  // Never any other cookie of the site.
  const others = [
    adminSessionCookieName({ NODE_ENV: "production", VERCEL_ENV: "production" } as never),
    adminSessionCookieName({} as never),
    adminPendingCookieName({ NODE_ENV: "production", VERCEL_ENV: "production" } as never),
    adminPendingCookieName({} as never),
    DEVICE_TRUST_COOKIE,
    ANON_SESSION_COOKIE,
  ];
  for (const env of [live, {}]) assert.equal(others.includes(studioSessionCookieName(env)), false);
});

test("same-origin: a request must name this site as its origin", () => {
  const from = (values: Record<string, string>) => ({ get: (name: string) => values[name] ?? null });
  assert.equal(sentFromThisSite(from({ origin: "https://thibut.com", host: "thibut.com" })), true);
  assert.equal(sentFromThisSite(from({ origin: "https://thibut.com", host: "internal", "x-forwarded-host": "thibut.com" })), true);
  assert.equal(sentFromThisSite(from({ origin: "https://evil.example", host: "thibut.com" })), false);
  assert.equal(sentFromThisSite(from({ origin: "https://thibut.com.evil.example", host: "thibut.com" })), false);
  assert.equal(sentFromThisSite(from({ host: "thibut.com" })), false);
  assert.equal(sentFromThisSite(from({ origin: "null", host: "thibut.com" })), false);
  assert.equal(sentFromThisSite(from({ origin: "https://thibut.com" })), false);
  // Every studio action that changes something asks it, and so does the picture route.
  const actions = read("src/app/studio/actions.ts");
  for (const name of ["requestStudioCodeAction", "verifyStudioCodeAction", "signOutStudioAction", "signOutEverywhereStudioAction", "submitProfileChangeAction", "withdrawProfileChangeAction", "acceptAgreementAction"]) {
    const body = actions.slice(actions.indexOf(`export async function ${name}(`));
    assert.match(body.slice(0, body.indexOf("\nexport async function ", 10) === -1 ? undefined : body.indexOf("\nexport async function ", 10)), /actionSentFromThisSite\(\)/, name);
  }
  assert.match(read("src/app/api/studio/profile/picture/route.ts"), /if \(!sentFromThisSite\(request\.headers\)\) return new NextResponse\("Not found", \{ status: 404 \}\)/);
});

// ── Asking for a code ────────────────────────────────────────────────────────

test("asking for a code: the answer is the same for a known, unknown, suspended and malformed address", async () => {
  const w = world();
  w.access.set("artist-b", { creatorId: "artist-b", email: "suspended@example.com", status: "SUSPENDED", locale: "en" });
  const known = await requestSignInCode(w.deps, { email: " Lan@Example.com ", clientIp: "203.0.113.1" });
  const unknown = await requestSignInCode(w.deps, { email: "nobody@example.com", clientIp: "203.0.113.2" });
  const suspended = await requestSignInCode(w.deps, { email: "suspended@example.com", clientIp: "203.0.113.3" });
  const malformed = await requestSignInCode(w.deps, { email: "not an address", clientIp: "203.0.113.4" });
  const admin = await requestSignInCode(w.deps, { email: "founder@thibut.com", clientIp: "203.0.113.6" });
  // What the caller may tell the visitor is `closed` alone, and it is the same for all five.
  for (const result of [known, unknown, suspended, malformed, admin]) assert.equal(result.closed, false);
  assert.ok(known.deliver);
  assert.deepEqual(known.deliver, { to: "lan@example.com", code: w.made[0], locale: "vi", requestedAt: T0 });
  for (const result of [unknown, suspended, malformed, admin]) assert.equal(result.deliver, null);
  assert.equal(w.codes.length, 1);
  // The action shows one sentence and one step for every one of them, and waits a floor.
  const action = read("src/app/studio/actions.ts");
  const body = action.slice(action.indexOf("export async function requestStudioCodeAction("), action.indexOf("export async function verifyStudioCodeAction("));
  assert.match(body, /return \{ step: "code", email: shown, notice: t\.codeSent, error: null \};\n\}/);
  assert.match(body, /after\(async \(\) => \{\s*await sendStudioCode\(delivery\);/);
  assert.match(body, /SIGN_IN_REQUEST_FLOOR_MS - \(Date\.now\(\) - started\)/);
  assert.equal(/deliver\b[^;]*\?\s*t\./.test(body), false, "the words never depend on whether a code was made");
  assert.match(en.studio.codeSent, /^If this address has studio access/);
});

test("a code is stored only as a keyed hash, and a new request kills the earlier code", async () => {
  const w = world();
  const first = await requestSignInCode(w.deps, { email: "lan@example.com", clientIp: "203.0.113.1" });
  w.advance(MINUTE);
  const second = await requestSignInCode(w.deps, { email: "lan@example.com", clientIp: "203.0.113.1" });
  assert.ok(first.deliver && second.deliver);
  assert.notEqual(first.deliver!.code, second.deliver!.code);
  for (const row of w.codes) {
    assert.match(row.codeHash, /^[0-9a-f]{64}$/);
    assert.equal(JSON.stringify(row).includes(first.deliver!.code), false);
    assert.equal(JSON.stringify(row).includes(second.deliver!.code), false);
  }
  assert.equal(w.codes[0].expiresAt.getTime() - w.codes[0].createdAt.getTime(), SIGN_IN_CODE_TTL_MS);
  assert.equal(SIGN_IN_CODE_TTL_MS, 10 * MINUTE);
  assert.ok(w.codes[0].invalidatedAt, "the earlier code is dead");
  const old = await verifySignInCode(w.deps, { email: "lan@example.com", code: first.deliver!.code, clientIp: "203.0.113.1" });
  assert.deepEqual(old, { ok: false, closed: false });
  const fresh = await verifySignInCode(w.deps, { email: "lan@example.com", code: second.deliver!.code, clientIp: "203.0.113.1" });
  assert.equal(fresh.ok, true);
  // The attempts hold keyed hashes, never an address.
  assert.equal(JSON.stringify(w.attempts).includes("lan@example.com"), false);
  assert.equal(JSON.stringify(w.attempts).includes("203.0.113.1"), false);
});

test("asking is capped per email and per network address, and fails closed when it cannot count", async () => {
  const w = world();
  for (let round = 0; round < CODE_REQUESTS_PER_EMAIL_PER_HOUR; round += 1) {
    const result = await requestSignInCode(w.deps, { email: "lan@example.com", clientIp: `198.51.100.${round}` });
    assert.ok(result.deliver, `request ${round + 1}`);
    // More than a minute apart, so each is given a new code (see the next test for less).
    w.advance(SIGN_IN_CODE_REISSUE_WAIT_MS + 1000);
  }
  const over = await requestSignInCode(w.deps, { email: "lan@example.com", clientIp: "198.51.100.99" });
  assert.deepEqual(over, { closed: false, deliver: null });
  // After the hour it works again.
  w.advance(61 * MINUTE);
  assert.ok((await requestSignInCode(w.deps, { email: "lan@example.com", clientIp: "198.51.100.99" })).deliver);

  const v = world();
  v.access.set("artist-b", { creatorId: "artist-b", email: "minh@example.com", status: "ACTIVE", locale: "en" });
  for (let round = 0; round < CODE_REQUESTS_PER_ADDRESS_PER_HOUR; round += 1) {
    await requestSignInCode(v.deps, { email: `guess${round}@example.com`, clientIp: "192.0.2.7" });
  }
  assert.equal((await requestSignInCode(v.deps, { email: "minh@example.com", clientIp: "192.0.2.7" })).deliver, null);
  assert.ok((await requestSignInCode(v.deps, { email: "minh@example.com", clientIp: "192.0.2.8" })).deliver);

  const broken = world();
  broken.breakDatabase(true);
  assert.deepEqual(await requestSignInCode(broken.deps, { email: "lan@example.com", clientIp: "192.0.2.1" }), { closed: false, deliver: null });
  assert.equal(broken.codes.length, 0);
});

// ── Trying a code ────────────────────────────────────────────────────────────

test("a right code signs in once; the code is single use and expires after ten minutes", async () => {
  const w = world();
  const asked = await requestSignInCode(w.deps, { email: "lan@example.com", clientIp: "203.0.113.5" });
  const code = asked.deliver!.code;
  const result = await verifySignInCode(w.deps, { email: "LAN@example.com", code: ` ${code.slice(0, 3)} ${code.slice(3)} `, clientIp: "203.0.113.5" });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.creatorId, "artist-a");
  assert.equal(isSessionTokenShape(result.token), true);
  assert.equal(result.expiresAt.getTime() - T0.getTime(), STUDIO_SESSION_ABSOLUTE_MS);
  // The session row holds the keyed hash of the token, never the token.
  assert.equal(w.sessions.length, 1);
  assert.equal(w.sessions[0].tokenHash, hashSessionToken(deriveStudioKey(SECRET, "session-token"), result.token));
  assert.equal(JSON.stringify(w.sessions).includes(result.token), false);
  assert.deepEqual(w.lastSignIn.get("artist-a"), T0);
  // Single use.
  assert.deepEqual(await verifySignInCode(w.deps, { email: "lan@example.com", code, clientIp: "203.0.113.5" }), { ok: false, closed: false });
  assert.equal(w.sessions.length, 1);

  const late = world();
  const lateCode = (await requestSignInCode(late.deps, { email: "lan@example.com", clientIp: "203.0.113.5" })).deliver!.code;
  late.advance(SIGN_IN_CODE_TTL_MS);
  assert.deepEqual(await verifySignInCode(late.deps, { email: "lan@example.com", code: lateCode, clientIp: "203.0.113.5" }), { ok: false, closed: false });
  assert.equal(late.sessions.length, 0);
});

test("every failure answers the same, and five wrong tries kill the code", async () => {
  const w = world();
  w.access.set("artist-b", { creatorId: "artist-b", email: "minh@example.com", status: "ACTIVE", locale: "en" });
  const code = (await requestSignInCode(w.deps, { email: "lan@example.com", clientIp: "203.0.113.5" })).deliver!.code;
  const failed = { ok: false, closed: false };
  const wrong = code === "000000" ? "111111" : "000000";
  // Unknown address, another artist's address with this code, malformed code, wrong code.
  assert.deepEqual(await verifySignInCode(w.deps, { email: "nobody@example.com", code, clientIp: "203.0.113.9" }), failed);
  assert.deepEqual(await verifySignInCode(w.deps, { email: "minh@example.com", code, clientIp: "203.0.113.9" }), failed);
  assert.deepEqual(await verifySignInCode(w.deps, { email: "lan@example.com", code: "12ab", clientIp: "203.0.113.9" }), failed);
  assert.equal(w.codes[0].failedTries, 0, "none of those counted against Lan's code");
  for (let round = 0; round < SIGN_IN_CODE_MAX_WRONG_TRIES; round += 1) {
    assert.deepEqual(await verifySignInCode(w.deps, { email: "lan@example.com", code: wrong, clientIp: "203.0.113.5" }), failed);
  }
  assert.equal(SIGN_IN_CODE_MAX_WRONG_TRIES, 5);
  assert.equal(w.codes[0].failedTries, 5);
  // The right code no longer works.
  assert.deepEqual(await verifySignInCode(w.deps, { email: "lan@example.com", code, clientIp: "203.0.113.5" }), failed);
  assert.equal(w.sessions.length, 0);
  // The action has one sentence for every failure.
  const action = read("src/app/studio/actions.ts");
  const body = action.slice(action.indexOf("export async function verifyStudioCodeAction("), action.indexOf("export async function signOutStudioAction("));
  assert.match(body, /const failed: StudioSignInState = \{ step: "code", email, notice: null, error: t\.codeFailed \};/);
  assert.match(body, /if \(!result\.ok\) return result\.closed \? \{[^}]*error: t\.closed \} : failed;/);
});

test("trying is capped per email even across new codes, and fails closed when the database is down", async () => {
  const w = world();
  let lastCode = "";
  for (let round = 0; round < CODE_TRIES_PER_EMAIL_PER_HOUR; round += 1) {
    if (round % 4 === 0) {
      w.advance(SIGN_IN_CODE_REISSUE_WAIT_MS + 1000);
      const asked = await requestSignInCode(w.deps, { email: "lan@example.com", clientIp: `198.51.100.${round}` });
      assert.ok(asked.deliver, `a new code in round ${round}`);
      lastCode = asked.deliver!.code;
    }
    await verifySignInCode(w.deps, { email: "lan@example.com", code: lastCode === "000000" ? "111111" : "000000", clientIp: `198.51.100.${round}` });
  }
  // The newest code is right, but this hour's tries are used up.
  assert.deepEqual(await verifySignInCode(w.deps, { email: "lan@example.com", code: lastCode, clientIp: "198.51.100.200" }), { ok: false, closed: false });
  assert.equal(w.sessions.length, 0);

  const broken = world();
  const code = (await requestSignInCode(broken.deps, { email: "lan@example.com", clientIp: "192.0.2.1" })).deliver!.code;
  broken.breakDatabase(true);
  assert.deepEqual(await verifySignInCode(broken.deps, { email: "lan@example.com", code, clientIp: "192.0.2.1" }), { ok: false, closed: false });
});

test("without a usable secret the studio is closed: no code, no sign-in, no session", async () => {
  const w = world();
  const closed = { ...w.deps, secret: null };
  assert.deepEqual(await requestSignInCode(closed, { email: "lan@example.com", clientIp: "192.0.2.1" }), { closed: true, deliver: null });
  assert.deepEqual(await verifySignInCode(closed, { email: "lan@example.com", code: "123456", clientIp: "192.0.2.1" }), { ok: false, closed: true });
  assert.deepEqual(await resolveStudioSession(closed, newSessionToken()), { status: "closed" });
  assert.equal(w.attempts.length, 0, "nothing was read or stored");
  // And the administrator cannot invite: the refusal names the variable.
  const refused = await inviteArtistToStudio(closed, { artistId: "artist-b", email: "minh@example.com", locale: "en", adminId: "admin-1" });
  assert.equal(refused.ok, false);
  assert.match(refused.message, /ARTIST_SESSION_SECRET/);
  assert.equal(w.access.has("artist-b"), false);
});

// ── Sessions ─────────────────────────────────────────────────────────────────

test("a session: 7 days idle, 30 days at most, ended by sign-out, and never trusted from the cookie alone", async () => {
  const w = world();
  const { token, sessionId } = await signIn(w);
  assert.deepEqual(await resolveStudioSession(w.deps, token), {
    status: "signed-in",
    creatorId: "artist-a",
    sessionId,
    email: "lan@example.com",
    locale: "vi",
  });
  // A token nobody was given, a changed token, the hash itself: signed out.
  assert.deepEqual(await resolveStudioSession(w.deps, newSessionToken()), { status: "signed-out" });
  assert.deepEqual(await resolveStudioSession(w.deps, w.sessions[0].tokenHash), { status: "signed-out" });
  assert.deepEqual(await resolveStudioSession(w.deps, undefined), { status: "signed-out" });
  // A token made with another secret (the admin's, say) signs nobody in.
  assert.deepEqual(await resolveStudioSession({ ...w.deps, secret: "x".repeat(40) }, token), { status: "signed-out" });

  // Used every six days, it lives until day 30 and not beyond.
  for (let day = 6; day <= 24; day += 6) {
    w.advance(6 * DAY);
    assert.equal((await resolveStudioSession(w.deps, token)).status, "signed-in", `day ${day}`);
  }
  w.advance(6 * DAY);
  assert.deepEqual(await resolveStudioSession(w.deps, token), { status: "signed-out" });
  assert.equal(STUDIO_SESSION_ABSOLUTE_MS, 30 * DAY);

  // Idle for seven days: signed out, though younger than thirty.
  const idle = world();
  const second = await signIn(idle);
  idle.advance(STUDIO_SESSION_IDLE_MS - MINUTE);
  assert.equal((await resolveStudioSession(idle.deps, second.token)).status, "signed-in");
  idle.advance(STUDIO_SESSION_IDLE_MS);
  assert.deepEqual(await resolveStudioSession(idle.deps, second.token), { status: "signed-out" });

  // Sign-out ends it on the server, not only in the browser.
  const out = world();
  const third = await signIn(out);
  await out.store.revokeSession(third.sessionId, "artist-a", out.deps.now());
  assert.deepEqual(await resolveStudioSession(out.deps, third.token), { status: "signed-out" });
  // A database that cannot answer signs nobody in.
  const down = world();
  const fourth = await signIn(down);
  down.breakDatabase(true);
  assert.deepEqual(await resolveStudioSession(down.deps, fourth.token), { status: "signed-out" });
});

test("signing in rotates the session; one artist can never end or use another's", async () => {
  const w = world();
  w.access.set("artist-b", { creatorId: "artist-b", email: "minh@example.com", status: "ACTIVE", locale: "en" });
  const first = await signIn(w, "lan@example.com", "203.0.113.5");
  w.advance(MINUTE);
  const second = await signIn(w, "lan@example.com", "203.0.113.5", first.token);
  assert.notEqual(second.token, first.token);
  assert.deepEqual(await resolveStudioSession(w.deps, first.token), { status: "signed-out" });
  assert.equal((await resolveStudioSession(w.deps, second.token)).status, "signed-in");
  // Minh's session is Minh's: Lan's id cannot revoke it.
  const minh = await signIn(w, "minh@example.com", "203.0.113.77");
  await w.store.revokeSession(minh.sessionId, "artist-a", w.deps.now());
  const who = await resolveStudioSession(w.deps, minh.token);
  assert.equal(who.status === "signed-in" && who.creatorId, "artist-b");
  // "Sign out everywhere" ends Lan's sessions and leaves Minh's.
  assert.equal(await w.store.revokeAllSessions("artist-a", w.deps.now()), 1);
  assert.deepEqual(await resolveStudioSession(w.deps, second.token), { status: "signed-out" });
  assert.equal((await resolveStudioSession(w.deps, minh.token)).status, "signed-in");
});

// ── What the administrator does ──────────────────────────────────────────────

test("inviting: only an existing artist, only an address nobody else has, in the artist's language", async () => {
  const w = world();
  const invite = (artistId: string, email: unknown, locale: "en" | "vi" = "vi") =>
    inviteArtistToStudio(w.deps, { artistId, email, locale, adminId: "admin-1" });
  assert.deepEqual(await invite("artist-b", "not an address"), { ok: false, message: INVITE_EMAIL_INVALID });
  assert.equal((await invite("nobody", "new@example.com")).ok, false);
  // The administrator's own address, and another artist's, are refused.
  assert.deepEqual(await invite("artist-b", "Founder@thibut.com"), { ok: false, message: INVITE_EMAIL_IN_USE });
  assert.deepEqual(await invite("artist-b", "lan@example.com"), { ok: false, message: INVITE_EMAIL_IN_USE });
  assert.equal(w.access.has("artist-b"), false);
  assert.equal(w.invitations.length, 0);
  const done = await invite("artist-b", " Minh@Example.com ", "en");
  assert.equal(done.ok, true);
  assert.deepEqual(w.access.get("artist-b"), { creatorId: "artist-b", email: "minh@example.com", status: "ACTIVE", locale: "en" });
  assert.deepEqual(w.invitations, [{ to: "minh@example.com", locale: "en" }]);
  // Resending to the same address keeps the artist signed in.
  const session = await signIn(w, "minh@example.com", "203.0.113.9");
  assert.equal((await invite("artist-b", "minh@example.com", "en")).ok, true);
  assert.equal((await resolveStudioSession(w.deps, session.token)).status, "signed-in");
  // Without email set up the invitation is refused and says so.
  const noEmail = await inviteArtistToStudio({ ...w.deps, emailConfigured: false }, { artistId: "artist-b", email: "minh@example.com", locale: "en", adminId: "admin-1" });
  assert.equal(noEmail.ok, false);
  assert.match(noEmail.message, /RESEND_API_KEY/);
  // No message of the invitation ever holds a code.
  assert.equal(/\b\d{6}\b/.test(done.message), false);
});

test("suspending, or changing the address, ends every session at once and kills waiting codes", async () => {
  const w = world();
  const session = await signIn(w);
  const waiting = (await requestSignInCode(w.deps, { email: "lan@example.com", clientIp: "203.0.113.50" })).deliver!.code;
  const suspended = await suspendStudioAccess(w.deps, "artist-a");
  assert.equal(suspended.ok, true);
  assert.match(suspended.message, /1 open session was ended/);
  assert.deepEqual(await resolveStudioSession(w.deps, session.token), { status: "signed-out" });
  assert.deepEqual(await verifySignInCode(w.deps, { email: "lan@example.com", code: waiting, clientIp: "203.0.113.50" }), { ok: false, closed: false });
  assert.equal((await requestSignInCode(w.deps, { email: "lan@example.com", clientIp: "203.0.113.51" })).deliver, null);
  // Even a session row someone forgot to revoke is useless while access is suspended.
  w.sessions[0].revokedAt = null;
  assert.deepEqual(await resolveStudioSession(w.deps, session.token), { status: "signed-out" });
  assert.equal((await suspendStudioAccess(w.deps, "artist-b")).ok, false);

  const v = world();
  const before = await signIn(v);
  const oldCode = (await requestSignInCode(v.deps, { email: "lan@example.com", clientIp: "203.0.113.60" })).deliver!.code;
  assert.equal((await inviteArtistToStudio(v.deps, { artistId: "artist-a", email: "lan.new@example.com", locale: "vi", adminId: "admin-1" })).ok, true);
  assert.deepEqual(await resolveStudioSession(v.deps, before.token), { status: "signed-out" });
  assert.deepEqual(await verifySignInCode(v.deps, { email: "lan@example.com", code: oldCode, clientIp: "203.0.113.60" }), { ok: false, closed: false });
  assert.deepEqual(await verifySignInCode(v.deps, { email: "lan.new@example.com", code: oldCode, clientIp: "203.0.113.60" }), { ok: false, closed: false });
  assert.equal((await requestSignInCode(v.deps, { email: "lan@example.com", clientIp: "203.0.113.61" })).deliver, null);
  assert.ok((await requestSignInCode(v.deps, { email: "lan.new@example.com", clientIp: "203.0.113.62" })).deliver);
});

// ── An artist is never an administrator ──────────────────────────────────────

const STUDIO_FILES = [
  "src/lib/artists/studio.ts",
  "src/lib/artists/studioAuth.ts",
  "src/lib/artists/studioSession.ts",
  "src/lib/artists/studioStore.ts",
  "src/lib/artists/studioPage.ts",
  "src/lib/artists/studioRuntime.ts",
  "src/lib/artists/studioAgreement.ts",
  "src/lib/artists/studioForms.ts",
  "src/lib/artists/profileChange.ts",
  "src/lib/artists/workSubmission.ts",
  "src/lib/artists/workSubmissionStore.ts",
  "src/lib/artists/workSubmissionRuntime.ts",
  "src/app/studio/actions.ts",
  "src/app/studio/layout.tsx",
  "src/app/studio/page.tsx",
  "src/app/studio/sign-in/page.tsx",
  "src/app/studio/profile/page.tsx",
  "src/app/studio/account/page.tsx",
  "src/app/studio/works/actions.ts",
  "src/app/studio/works/page.tsx",
  "src/app/studio/works/new/page.tsx",
  "src/app/studio/works/[id]/page.tsx",
  "src/app/api/studio/profile/picture/route.ts",
  "src/app/api/studio/works/upload/route.ts",
  "src/app/api/studio/works/[id]/file/route.ts",
  "src/components/artists/studio/StudioFrame.tsx",
  "src/components/artists/studio/WorkFileUploader.tsx",
  "src/components/artists/studio/workBanner.ts",
  "src/components/artists/studio/StudioSignInForm.tsx",
  "src/components/artists/studio/StudioProfileForm.tsx",
  "src/components/artists/studio/StudioPictureUpload.tsx",
  "src/components/artists/studio/StudioAgreementForm.tsx",
];

function allSources(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) allSources(full, out);
    else if (/\.tsx?$/.test(entry.name)) out.push(path.relative(ROOT, full).split(path.sep).join("/"));
  }
  return out;
}

test("separation: the studio's session is a different mechanism from the admin's and from the old customer seam", () => {
  // 1. The studio's code never touches the admin's session, cookies, credential or identity,
  //    nor the old customer seam.
  for (const file of STUDIO_FILES) {
    const source = withoutComments(read(file));
    assert.equal(
      /utils\/admin\/auth|auth\/admin-(cookies|identity|session)|AdminSession|AdminCredential|adminSession|adminCredential|requireAdmin|assertAdminApi|getSessionUser|resolveAuthenticatedDbUserId|DEVICE_TRUST_COOKIE|ANON_SESSION_COOKIE|verifyDeviceTrustToken|verifyAnonSessionToken/.test(source),
      false,
      `${file} touches the admin's or the old customer's sign-in`
    );
    // 2. And it never writes a User row, a role or a credential: an artist gets no account there.
    assert.equal(/\buser\.(create|update|upsert|updateMany|createMany)\b|\buserRole\b|\brole\b\s*:/.test(source), false, `${file} writes a user or a role`);
  }
  // 3. Nothing that decides "is this the administrator" or "is this a signed-in customer"
  //    reads the studio's cookie, session or checks.
  const deciders = [
    "src/utils/admin/auth.ts",
    "src/lib/auth/session.ts",
    "src/lib/auth/admin-cookies.ts",
    "src/lib/services/personalization/sessionAuth.ts",
    "src/app/actions/creator-studio.ts",
    "src/lib/security/legacy-api.ts",
    "src/proxy.ts",
  ];
  for (const file of [...deciders, ...allSources(path.join(ROOT, "src", "lib", "auth"))]) {
    const source = read(file);
    assert.equal(/tb_artist|studioSession|studioAuth|ArtistSession|artistSession|requireArtist|assertArtistApi|ARTIST_SESSION_SECRET/.test(source), false, `${file} knows the studio's session`);
  }
  // 4. The studio's checks are used only by the studio's own pages, actions and route.
  const users = allSources(path.join(ROOT, "src"))
    .filter((file) => /\b(requireArtist|assertArtistApi|getArtistIdentity|studioPage)\(/.test(withoutComments(read(file))))
    .sort();
  assert.deepEqual(users, [
    "src/app/api/studio/profile/picture/route.ts",
    "src/app/api/studio/works/[id]/file/route.ts",
    "src/app/api/studio/works/upload/route.ts",
    "src/app/studio/account/page.tsx",
    "src/app/studio/actions.ts",
    "src/app/studio/page.tsx",
    "src/app/studio/profile/page.tsx",
    "src/app/studio/sign-in/page.tsx",
    "src/app/studio/works/[id]/page.tsx",
    "src/app/studio/works/actions.ts",
    "src/app/studio/works/new/page.tsx",
    "src/app/studio/works/page.tsx",
    "src/lib/artists/studioPage.ts",
    "src/lib/artists/studioSession.ts",
  ]);
  // 5. The studio cookie is set and cleared in one file only.
  const setters = allSources(path.join(ROOT, "src")).filter((file) => /studioSessionCookie(Options|Clearing)\(/.test(read(file))).sort();
  assert.deepEqual(setters, ["src/lib/artists/studio.ts", "src/lib/artists/studioSession.ts"]);
  // 6. The customer seam still answers "nobody", so every old creator action is still closed
  //    to everyone, a signed-in artist included.
  assert.match(read("src/lib/auth/session.ts"), /export async function getSessionUser\(\): Promise<SessionUser \| null> \{\n  return null;\n\}/);
  // 7. The artist's User row is still the non-login row: no email, no role.
  assert.deepEqual(artistUserData("Lan"), { name: "Lan", email: null, phoneNumber: null, status: "CLOSED" });
  // 8. Admin pages and admin routes ask for the administrator, never for an artist.
  for (const file of allSources(path.join(ROOT, "src", "app", "adm")).concat(allSources(path.join(ROOT, "src", "app", "api", "admin")))) {
    assert.equal(/\b(requireArtist|assertArtistApi|getArtistIdentity)\(/.test(read(file)), false, `${file} accepts a studio session`);
  }
});

test("every signed-in studio page checks the artist itself, shows only sections that exist, and is never indexed", () => {
  for (const page of [
    "src/app/studio/page.tsx",
    "src/app/studio/profile/page.tsx",
    "src/app/studio/account/page.tsx",
    "src/app/studio/works/page.tsx",
    "src/app/studio/works/new/page.tsx",
    "src/app/studio/works/[id]/page.tsx",
  ]) {
    const source = read(page);
    const body = source.slice(source.indexOf("export default async function"));
    const first = body.slice(body.indexOf(") {\n") + 4).replace(/^(\s*\/\/[^\n]*\n)*/, "");
    assert.match(first, /^\s*const \{[^}]*\} = await studioPage\(\);/, `${page} must start with the studio check`);
    assert.match(source, /robots: \{ index: false, follow: false \}/, page);
    assert.match(source, /export const dynamic = "force-dynamic"/, page);
    if (page !== "src/app/studio/works/[id]/page.tsx") {
      // Whose data is read is the session's artist, never an address or a query value.
      assert.equal(/searchParams[^\n]*\b(id|artist|creator)\b|params: Promise<\{ id/.test(source), false, page);
    } else {
      assert.match(source, /loadForCreator\(id, artist\.creatorId\)/, `${page} must scope submission lookup to artist.creatorId`);
    }
  }
  assert.match(read("src/lib/artists/studioPage.ts"), /const artist = await requireArtist\(\);\n/);
  assert.match(read("src/app/studio/layout.tsx"), /robots: \{ index: false, follow: false \}/);
  assert.equal(/studio/i.test(read("src/app/sitemap.ts")), false, "the studio is not in the sitemap");
  // Only the four sections that exist: no earnings or payouts yet.
  const frame = read("src/components/artists/studio/StudioFrame.tsx");
  assert.deepEqual([...frame.matchAll(/\{ key: "(\w+)", href:/g)].map((match) => match[1]), ["overview", "profile", "works", "account"]);
  for (const s of [en.studio, vi.studio]) {
    assert.deepEqual(Object.keys(s).filter((key) => key.startsWith("nav")).sort(), ["navAccount", "navLabel", "navOverview", "navProfile", "navWorks"]);
  }
  // What the studio shows of a profile leaves the shop's own notes in admin.
  const session = read("src/lib/artists/studioSession.ts");
  const shown = session.slice(session.indexOf("export async function loadStudioArtist("));
  assert.equal(/payoutNote|taxFormOnFile/.test(shown), false);
  assert.match(session, /export type StudioArtist = Omit<AdminArtist, "taxFormOnFile" \| "payoutNote">;/);
});

// ── Profile changes ──────────────────────────────────────────────────────────

/** A storage address inside the artist-picture folder, as the local private store writes one. */
const ARTIST_PICTURE_FOLDER = `local-private://${PICTURE_FOLDER_NAME}`;

const WORDS: StudioProfileWords = {
  errName: "name",
  errNameVi: "nameVi",
  errBio: "bio",
  errStyle: "style",
  errPlace: "place",
  errWebsite: "website",
  errLink: "link",
  errNotSaved: "not-saved",
  errPictureTooLarge: "too-large",
  errPictureNotImage: "not-image",
  errPictureStorage: "storage",
};

const STYLE = "11111111-1111-4111-8111-111111111111";
const HIDDEN_STYLE = "22222222-2222-4222-8222-222222222222";
const SPECIALTY = "33333333-3333-4333-8333-333333333333";

const FORM: Record<string, string> = {
  displayName: "  Nguyễn  Lan ",
  displayNameVi: "",
  bio: "I paint lotus ponds.\n\n\n<script>alert(1)</script>",
  bioVi: "Tôi vẽ đầm sen.",
  city: "Huế",
  country: "Việt Nam",
  websiteUrl: "https://lan.example/",
  linkLabel1: "Instagram",
  linkUrl1: "https://instagram.com/lan",
  [`style_${STYLE}`]: "on",
  [`style_${HIDDEN_STYLE}`]: "on",
  [`specialty_${SPECIALTY}`]: "on",
  // Things an artist might try to add to the form.
  slug: "someone-else",
  visible: "1",
  artistId: "artist-b",
  creatorId: "artist-b",
  handMadeAgreed: "on",
  payoutNote: "pay me more",
  status: "APPROVED",
};

const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x10, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20, 1, 2, 3, 4]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);

function changeWorld() {
  const changes: StoredProfileChange[] = [];
  const applied: ApprovedProfile[] = [];
  const removed: string[] = [];
  const stored: string[] = [];
  let ids = 0;
  let now = T0.getTime();
  let failing = false;
  let betweenReadAndWrite: (() => void) | null = null;
  const pendingOf = (creatorId: string) => changes.find((row) => row.creatorId === creatorId && row.status === "PENDING") ?? null;
  const make = (creatorId: string, at: Date): StoredProfileChange => {
    const row: StoredProfileChange = {
      id: `change-${(ids += 1)}`,
      creatorId,
      status: "PENDING",
      proposed: null,
      pictureObjectKey: null,
      declineNote: null,
      revision: 0,
      createdAt: at,
      updatedAt: at,
    };
    changes.push(row);
    return row;
  };
  const store: ProfileChangeStore = {
    async loadPending(creatorId) {
      return pendingOf(creatorId);
    },
    async loadById(changeId) {
      // A copy, as a database gives: what is read does not change when the row does.
      const row = changes.find((change) => change.id === changeId);
      return row ? { ...row } : null;
    },
    async visibleListIds(ids) {
      if (failing) throw new Error("down");
      return { styleIds: ids.styleIds.filter((id) => id === STYLE), specialtyIds: ids.specialtyIds.filter((id) => id === SPECIALTY) };
    },
    async savePendingText(creatorId, proposal, at) {
      const row = pendingOf(creatorId) ?? make(creatorId, at);
      row.proposed = JSON.parse(JSON.stringify(proposal));
      row.revision += 1;
      row.updatedAt = at;
    },
    async savePendingPicture(creatorId, objectKey, at) {
      if (failing) throw new Error("down");
      const row = pendingOf(creatorId) ?? make(creatorId, at);
      const before = row.pictureObjectKey;
      row.pictureObjectKey = objectKey;
      row.revision += 1;
      row.updatedAt = at;
      return before;
    },
    async withdrawPending(creatorId) {
      const row = pendingOf(creatorId);
      if (!row) return null;
      row.status = "WITHDRAWN";
      row.revision += 1;
      return { pictureObjectKey: row.pictureObjectKey };
    },
    // As the real store: the write lands only on the row that was reviewed (same revision,
    // same proposed picture), in one step.
    async applyApproved(approved) {
      const row = changes.find((change) => change.id === approved.changeId);
      if (!row || row.status !== "PENDING") return { ok: false, reason: "not-pending" };
      if (row.revision !== approved.reviewed.revision || row.pictureObjectKey !== approved.reviewed.pictureObjectKey) {
        return { ok: false, reason: "changed" };
      }
      if (approved.proposal && !approved.proposal.styleIds.includes(STYLE)) return { ok: false, reason: "no-style" };
      row.status = "APPROVED";
      row.revision += 1;
      applied.push(approved);
      return { ok: true, replacedPictureKey: approved.picture ? `${ARTIST_PICTURE_FOLDER}/old.webp` : null };
    },
    async decline(decision) {
      const row = changes.find((change) => change.id === decision.changeId);
      if (!row || row.status !== "PENDING") return { ok: false, reason: "not-pending" };
      if (row.revision !== decision.reviewed.revision || row.pictureObjectKey !== decision.reviewed.pictureObjectKey) {
        return { ok: false, reason: "changed" };
      }
      row.status = "DECLINED";
      row.revision += 1;
      row.declineNote = decision.note;
      return { ok: true };
    },
  };
  const deps: ProfileChangeDeps = {
    store,
    files: {
      async encode(bytes) {
        return bytes[0] === 0x89 ? WEBP : null;
      },
      async store() {
        const key = `${ARTIST_PICTURE_FOLDER}/file-${stored.length + 1}.webp`;
        stored.push(key);
        return key;
      },
      async remove(objectKey) {
        removed.push(objectKey);
      },
      newId: () => {
        // Runs between the use case's read of the change set and its write: the moment a race happens.
        const hook = betweenReadAndWrite;
        betweenReadAndWrite = null;
        hook?.();
        return "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      },
    },
    now: () => new Date(now),
  };
  /** What the administrator's page was showing for a change set when it was drawn. */
  const reviewedOf = (changeId: string): string => profileChangeVersion(changes.find((row) => row.id === changeId)!);
  return {
    deps,
    changes,
    applied,
    removed,
    stored,
    reviewedOf,
    advance: (ms: number) => void (now += ms),
    fail: (value: boolean) => void (failing = value),
    /** Runs once, after the next approval has read the change set and before it writes. */
    duringNextApproval: (hook: () => void) => void (betweenReadAndWrite = hook),
  };
}

test("a profile change: one waiting set per artist, only the allowed fields, only the artist's own", async () => {
  const w = changeWorld();
  assert.deepEqual(await submitProfileChange(w.deps, "artist-a", FORM, WORDS), { ok: true });
  assert.equal(w.changes.length, 1);
  const change = w.changes[0];
  assert.equal(change.creatorId, "artist-a", "the form's artistId and creatorId fields are ignored");
  assert.equal(change.status, "PENDING");
  const proposal = proposalOf(change.proposed);
  assert.ok(proposal);
  // Exactly the ten fields, nothing an artist added.
  assert.deepEqual(Object.keys(change.proposed as object).sort(), [...PROFILE_PROPOSAL_KEYS].sort());
  assert.equal(PROFILE_PROPOSAL_KEYS.includes("slug" as never), false);
  assert.equal(proposal!.displayName, "Nguyễn Lan");
  assert.equal(proposal!.displayNameVi, null);
  assert.deepEqual(proposal!.links, [{ label: "Instagram", url: "https://instagram.com/lan" }]);
  // A hidden style cannot be proposed; the visible one stays.
  assert.deepEqual(proposal!.styleIds, [STYLE]);
  assert.deepEqual(proposal!.specialtyIds, [SPECIALTY]);
  // Sending again replaces the same set; another artist gets their own.
  w.advance(MINUTE);
  assert.deepEqual(await submitProfileChange(w.deps, "artist-a", { ...FORM, city: "Đà Nẵng" }, WORDS), { ok: true });
  assert.equal(w.changes.length, 1);
  assert.equal(proposalOf(w.changes[0].proposed)!.city, "Đà Nẵng");
  assert.deepEqual(await submitProfileChange(w.deps, "artist-b", FORM, WORDS), { ok: true });
  assert.equal(w.changes.length, 2);
  // The one-waiting rule is also the database's (a partial unique index).
  assert.match(read("prisma/migrations/0025_artist_studio/migration.sql"), /CREATE UNIQUE INDEX "ArtistProfileChange_one_pending_per_artist" ON "ArtistProfileChange"\("creatorId"\) WHERE "status" = 'PENDING';/);
  // Refusals, each in the reader's words, with nothing stored.
  const refused: Array<[Record<string, string>, string]> = [
    [{ ...FORM, displayName: "L" }, "name"],
    [{ ...FORM, bio: "x".repeat(2001) }, "bio"],
    [{ ...FORM, websiteUrl: "http://lan.example" }, "website"],
    [{ ...FORM, websiteUrl: "javascript:alert(1)" }, "website"],
    [{ ...FORM, linkUrl1: "ftp://x.example" }, "link"],
    [{ ...FORM, [`style_${STYLE}`]: "" }, "style"],
    [{ ...FORM, city: "x".repeat(61) }, "place"],
  ];
  const fresh = changeWorld();
  for (const [fields, message] of refused) {
    assert.deepEqual(await submitProfileChange(fresh.deps, "artist-a", fields, WORDS), { ok: false, message });
  }
  assert.equal(fresh.changes.length, 0);
  fresh.fail(true);
  assert.deepEqual(await submitProfileChange(fresh.deps, "artist-a", FORM, WORDS), { ok: false, message: "not-saved" });
  // The form's echo never carries a file or a framework field.
  const form = new FormData();
  form.set("displayName", "Lan");
  form.set("$ACTION_ID_x", "1");
  form.set("image", new Blob(["x"]), "x.png");
  assert.deepEqual(textFields(form), { displayName: "Lan" });
});

test("withdrawing: the artist's own waiting set only; its proposed picture file is removed", async () => {
  const w = changeWorld();
  await submitProfileChange(w.deps, "artist-a", FORM, WORDS);
  await submitProfileChange(w.deps, "artist-b", FORM, WORDS);
  assert.deepEqual(await proposeProfilePicture(w.deps, "artist-a", PNG, WORDS), { ok: true });
  assert.deepEqual(await withdrawProfileChange(w.deps, "artist-a", WORDS), { ok: true });
  assert.deepEqual(w.changes.map((row) => [row.creatorId, row.status]), [["artist-a", "WITHDRAWN"], ["artist-b", "PENDING"]]);
  assert.deepEqual(w.removed, [`${ARTIST_PICTURE_FOLDER}/file-1.webp`]);
  // Nothing waiting: nothing happens.
  assert.deepEqual(await withdrawProfileChange(w.deps, "artist-a", WORDS), { ok: true });
  assert.equal(w.changes.filter((row) => row.status === "WITHDRAWN").length, 1);
  // A withdrawn set can no longer be approved or declined.
  const gone = await approveProfileChange(w.deps, { changeId: "change-1", fields: FORM, adminId: "admin-1", reviewed: w.reviewedOf("change-1") });
  assert.deepEqual(gone, { ok: false, message: CHANGE_NOT_WAITING });
  assert.deepEqual(await declineProfileChange(w.deps, { changeId: "change-1", note: "", adminId: "admin-1", reviewed: w.reviewedOf("change-1") }), { ok: false, message: CHANGE_NOT_WAITING });
  assert.equal(w.applied.length, 0);
});

test("a proposed picture: checked, written again, private until approved, and the earlier proposal's file removed", async () => {
  const w = changeWorld();
  assert.deepEqual(await proposeProfilePicture(w.deps, "artist-a", new Uint8Array(ARTIST_PICTURE_MAX_BYTES + 1), WORDS), { ok: false, status: 413, message: "too-large" });
  assert.deepEqual(await proposeProfilePicture(w.deps, "artist-a", new TextEncoder().encode("<svg onload=alert(1)>"), WORDS), { ok: false, status: 400, message: "not-image" });
  assert.equal(w.stored.length, 0);
  assert.deepEqual(await proposeProfilePicture(w.deps, "artist-a", PNG, WORDS), { ok: true });
  assert.equal(w.changes.length, 1);
  assert.equal(w.changes[0].pictureObjectKey, `${ARTIST_PICTURE_FOLDER}/file-1.webp`);
  assert.equal(w.changes[0].proposed, null, "a picture alone is a change set too");
  assert.equal(w.applied.length, 0, "the profile's own picture is untouched");
  // A second picture replaces the first and removes its file.
  assert.deepEqual(await proposeProfilePicture(w.deps, "artist-a", PNG, WORDS), { ok: true });
  assert.equal(w.changes[0].pictureObjectKey, `${ARTIST_PICTURE_FOLDER}/file-2.webp`);
  assert.deepEqual(w.removed, [`${ARTIST_PICTURE_FOLDER}/file-1.webp`]);
  // A file that could not be recorded is not left behind.
  w.fail(true);
  assert.deepEqual(await proposeProfilePicture(w.deps, "artist-a", PNG, WORDS), { ok: false, status: 503, message: "not-saved" });
  assert.deepEqual(w.removed, [`${ARTIST_PICTURE_FOLDER}/file-1.webp`, `${ARTIST_PICTURE_FOLDER}/file-3.webp`]);

  // The waiting picture has ONE address, and only the administrator can read it.
  const route = read("src/app/api/admin/artists/profile-changes/[id]/picture/route.ts");
  const handler = route.slice(route.indexOf("export async function GET("));
  assert.match(handler, /^[^\n]*\{\n  try \{\n    await assertAdminApi\(\);/);
  assert.match(handler, /const bytes = await readPendingProfilePicture\(id\);\n  if \(!bytes\) return NOT_FOUND\(\);/);
  assert.match(handler, /"Cache-Control": "private, no-store"/);
  assert.match(handler, /"X-Content-Type-Options": "nosniff"/);
  const runtime = read("src/lib/artists/studioRuntime.ts");
  const reader = runtime.slice(runtime.indexOf("export async function readPendingProfilePicture("));
  assert.match(reader, /change && change\.status === "PENDING" \? change\.pictureObjectKey : null/);
  assert.match(reader, /if \(!key \|\| !objectKeyInFolder\(key, ARTIST_PICTURE_FOLDER\)\) return null;/);
  assert.match(reader, /return bytes && isWebp\(bytes\) \? bytes : null;/);
  // It is read by that admin route alone.
  assert.deepEqual(
    allSources(path.join(ROOT, "src")).filter((file) => /readPendingProfilePicture\(/.test(read(file))).sort(),
    ["src/app/api/admin/artists/profile-changes/[id]/picture/route.ts", "src/lib/artists/studioRuntime.ts"]
  );
  // The studio never draws it, and no studio page, route or component names its file or address.
  for (const file of STUDIO_FILES.filter((name) => name.startsWith("src/app/") || name.startsWith("src/components/"))) {
    const source = withoutComments(read(file));
    assert.equal(/profile-changes|pictureObjectKey/.test(source), false, `${file} names the waiting picture's file or address`);
  }
  // The public picture route knows nothing of waiting changes.
  assert.equal(/ProfileChange|profileChange/.test(read("src/app/artist-picture/[id]/route.ts")), false);
  // The studio's upload route takes no artist id: the session says whose it is.
  const upload = read("src/app/api/studio/profile/picture/route.ts");
  assert.match(upload, /proposeProfilePicture\(profileChangeDeps\(\), artist\.creatorId, bytes, CODES\)/);
  assert.equal(/params/.test(upload), false);
});

test("approving writes exactly the proposed fields (as corrected), once; declining writes nothing", async () => {
  const w = changeWorld();
  await submitProfileChange(w.deps, "artist-a", FORM, WORDS);
  await proposeProfilePicture(w.deps, "artist-a", PNG, WORDS);
  const stored = proposalOf(w.changes[0].proposed)!;
  // The administrator corrects the Vietnamese bio; everything else is the proposal.
  const corrected = { ...proposalFields(stored), bioVi: "Tôi vẽ những đầm sen.", slug: "other", visible: "1", payoutNote: "x" };
  const reviewed = w.reviewedOf("change-1");
  const approved = await approveProfileChange(w.deps, { changeId: "change-1", fields: corrected, adminId: "admin-1", reviewed });
  assert.equal(approved.ok, true);
  assert.equal(approved.ok && approved.creatorId, "artist-a");
  assert.equal(w.applied.length, 1);
  const written = w.applied[0];
  assert.equal(written.creatorId, "artist-a");
  assert.equal(written.adminId, "admin-1");
  assert.deepEqual(written.proposal, { ...stored, bioVi: "Tôi vẽ những đầm sen." } satisfies ProfileProposal);
  assert.deepEqual(Object.keys(written.proposal!).sort(), [...PROFILE_PROPOSAL_KEYS].sort());
  // The picture gets a new public address and keeps its file; the old profile file is removed.
  assert.deepEqual(written.picture, { path: "/artist-picture/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", objectKey: `${ARTIST_PICTURE_FOLDER}/file-1.webp` });
  assert.deepEqual(w.removed, [`${ARTIST_PICTURE_FOLDER}/old.webp`]);
  // Twice is once.
  assert.deepEqual(await approveProfileChange(w.deps, { changeId: "change-1", fields: corrected, adminId: "admin-1", reviewed }), { ok: false, message: CHANGE_NOT_WAITING });
  assert.equal(w.applied.length, 1);

  // The store's write names the profile's columns one by one: never the address word, the
  // "shown" switch, the confirmation or the shop's notes.
  const artistStore = read("src/lib/artists/artistStore.ts");
  const write = artistStore.slice(artistStore.indexOf("export async function writeApprovedProfile("), artistStore.indexOf("export async function recordConfirmationIfNone("));
  assert.match(write, /data: \{ displayName: text\.displayName, bio: text\.bio \},/);
  assert.equal(/\b(slug|visible|handMadeAgreedAt|handMadeAgreementVersion|payoutNote|taxFormOnFile|userId|status)\b\s*:/.test(withoutComments(write)), false);

  // A bad correction is refused in the administrator's words, and nothing is written.
  const v = changeWorld();
  await submitProfileChange(v.deps, "artist-a", FORM, WORDS);
  const bad = await approveProfileChange(v.deps, { changeId: "change-1", fields: { ...FORM, websiteUrl: "http://x" }, adminId: "admin-1", reviewed: v.reviewedOf("change-1") });
  assert.deepEqual(bad, { ok: false, message: ADMIN_PROPOSAL_WORDS.errWebsite });
  assert.equal(v.applied.length, 0);
  assert.equal(v.changes[0].status, "PENDING");
  // Declining: a note for the artist, the proposed picture removed, the profile untouched.
  await proposeProfilePicture(v.deps, "artist-a", PNG, WORDS);
  const declined = await declineProfileChange(v.deps, { changeId: "change-1", note: "  Please send the bio again.  ", adminId: "admin-1", reviewed: v.reviewedOf("change-1") });
  assert.equal(declined.ok, true);
  assert.equal(declined.ok && declined.note, "Please send the bio again.");
  assert.equal(v.changes[0].status, "DECLINED");
  assert.equal(v.applied.length, 0);
  assert.deepEqual(v.removed, [`${ARTIST_PICTURE_FOLDER}/file-1.webp`]);
  assert.equal((await declineProfileChange(v.deps, { changeId: "change-1", note: "x".repeat(601), adminId: "admin-1", reviewed: v.reviewedOf("change-1") })).ok, false);
  // A picture-only set is approved without touching any text.
  const p = changeWorld();
  await proposeProfilePicture(p.deps, "artist-a", PNG, WORDS);
  assert.equal((await approveProfileChange(p.deps, { changeId: "change-1", fields: { displayName: "Hacked" }, adminId: "admin-1", reviewed: p.reviewedOf("change-1") })).ok, true);
  assert.equal(p.applied[0].proposal, null);
});

test("a stored proposal is checked again when read, and the parser keeps only safe values", () => {
  assert.equal(proposalOf(null), null);
  assert.equal(proposalOf("x"), null);
  assert.equal(proposalOf({ displayName: "L" }), null);
  const read = proposalOf({
    displayName: "Lan",
    websiteUrl: "javascript:alert(1)",
    links: [{ label: "x", url: "http://insecure.example" }, { label: "ok", url: "https://ok.example" }],
    styleIds: [STYLE, "not an id!", 7, STYLE],
    specialtyIds: "nope",
    slug: "evil",
  });
  assert.ok(read);
  assert.equal(read!.websiteUrl, null);
  assert.deepEqual(read!.links, [{ label: "ok", url: "https://ok.example/" }]);
  assert.deepEqual(read!.styleIds, [STYLE]);
  assert.deepEqual(read!.specialtyIds, []);
  assert.equal("slug" in read!, false);
  const parsed = parseProfileProposal(FORM, WORDS);
  assert.ok(parsed.ok);
  assert.equal(parsed.ok && /<script>/.test(parsed.proposal.bio ?? ""), true, "text is kept as typed and escaped where it is drawn");
});

// ── The agreement ────────────────────────────────────────────────────────────

test("the agreement: three statements, a summary marked as a summary, and a version that follows the wording", () => {
  for (const locale of ["en", "vi"] as const) {
    const t = locale === "en" ? en.studio : vi.studio;
    assert.equal(t.agreementStatements.length, 3);
    assert.equal(t.agreementSummary.length, 6);
    assert.deepEqual(agreementSentences(locale), [...t.agreementStatements, ...t.agreementSummary, t.agreementNotReplace]);
    // WHEN THIS FAILS: a sentence changed. Put the new hash (and today's date) in AGREEMENT_RECORD.
    assert.equal(agreementHash(locale), AGREEMENT_RECORD[locale].hash, `the ${locale} wording changed: record a new version`);
    assert.equal(agreementVersion(locale), `studio:${locale}@${AGREEMENT_RECORD[locale].date}#${AGREEMENT_RECORD[locale].hash}`);
    assert.equal(agreementShown(agreementVersion(locale), locale), true);
    assert.equal(agreementShown(agreementVersion(locale === "en" ? "vi" : "en"), locale), false);
    for (const bad of ["", null, "studio:en@2026-12-20#0000000000000000", `${agreementVersion(locale)} `]) assert.equal(agreementShown(bad, locale), false);
    // No commission number, no date, no payment method is promised.
    const all = agreementSentences(locale).join(" ");
    assert.equal(/\d+\s?%|\$\s?\d|PayPal|\b20\d\d\b/.test(all), false, locale);
  }
  assert.match(en.studio.agreementNotReplace, /^This is a summary\. It does not replace the written agreement/);
  assert.match(en.studio.agreementStatements[0], /drawn by hand by me, on paper or on a tablet\. None of it is generated by AI\./);
  assert.match(en.studio.agreementStatements[1], /non-exclusively and keep the rights myself/);
  assert.match(en.studio.agreementStatements[2], /automated translation tool .* a person checks the result/);
  assert.match(vi.studio.agreementStatements[0], /vẽ tay/);
  // What is recorded: the artist from the session, the session, the version and the sentences
  // of the page's language, and only for the wording the server would show now.
  const actions = read("src/app/studio/actions.ts");
  const accept = actions.slice(actions.indexOf("export async function acceptAgreementAction("));
  assert.match(accept, /if \(formData\.get\(AGREEMENT_TICK_FIELD\) !== "on"\) return/);
  assert.match(accept, /if \(!agreementShown\(formData\.get\(AGREEMENT_VERSION_FIELD\), locale\)\) return/);
  assert.match(accept, /creatorId: artist\.creatorId,\s*version: agreementVersion\(locale\),\s*locale,\s*sentences: agreementSentences\(locale\),\s*sessionId: artist\.sessionId,/);
  // It becomes the recorded confirmation only when none is on record, in the same transaction.
  const store = read("src/lib/artists/studioStore.ts");
  const record = store.slice(store.indexOf("export async function recordAgreement("));
  assert.match(record, /await prisma\.\$transaction\(async \(tx\) => \{/);
  assert.match(record, /recordConfirmationIfNone\(acceptance\.creatorId, acceptance\.at, `artist:\$\{acceptance\.version\}`, tx\)/);
  const artistStore = read("src/lib/artists/artistStore.ts");
  assert.match(artistStore.slice(artistStore.indexOf("export async function recordConfirmationIfNone(")), /if \(!row \|\| row\.handMadeAgreedAt !== null\) return;/);
});

// ── Emails ───────────────────────────────────────────────────────────────────

test("emails: the code is only in the body, says where and when it was asked for, and that Thi Bút never asks for it", () => {
  for (const locale of ["en", "vi"] as const) {
    const parts = studioEmailParts("code", locale, { code: "042917", requestedAt: T0, name: "Lan" });
    assert.equal(parts.subject.includes("042917"), false);
    assert.equal(parts.code, "042917");
    assert.equal(parts.link, null, "the code email carries no link to press");
    const plain = studioEmailPlain(parts);
    const html = studioEmailHtml(parts, locale);
    assert.equal(plain.split("042917").length, 2);
    assert.equal(html.split("042917").length, 2);
    assert.match(plain, /UTC/);
    assert.match(plain, /2026/);
    assert.equal(plain.includes("Lan"), false, "the code email is the same for everyone");
    assert.match(plain, locale === "en" ? /will never ask you for this code/ : /không bao giờ hỏi/);
    const invitation = studioEmailParts("invitation", locale, { name: "Lan" });
    assert.match(invitation.link ?? "", locale === "vi" ? /\/vi\/studio\/sign-in$/ : /[^i]\/studio\/sign-in$/);
    assert.equal(/\b\d{6}\b/.test(studioEmailPlain(invitation)), false);
    const declined = studioEmailParts("change-declined", locale, { name: "Lan", note: "<b>Please</b> resend" });
    assert.equal(studioEmailHtml(declined, locale).includes("<b>"), false, "the note is escaped");
    assert.match(studioEmailPlain(declined), /<b>Please<\/b> resend/);
    assert.equal(studioEmailParts("change-approved", locale, {}).note, null);
  }
  // Nothing logs or shows a code or an address.
  for (const file of ["src/lib/artists/studioEmails.ts", "src/lib/artists/studioAuth.ts", "src/app/studio/actions.ts", "src/app/adm/admin/(panel)/artists/studio-actions.ts", "src/lib/artists/studioStore.ts"]) {
    const logs = [...read(file).matchAll(/console\.\w+\(([^;]*)\);/g)].map((match) => match[1]);
    for (const line of logs) assert.equal(/\bcode\b|\bemail\b|\bto\b|token/.test(line.replace(/"[^"]*"|`[^`]*`/g, "")), false, `${file}: ${line}`);
  }
  for (const file of ["src/components/admin/StudioAccessBlock.tsx", "src/app/adm/admin/(panel)/artists/[id]/page.tsx"]) {
    assert.equal(/codeHash|tokenHash|\.code\b/.test(read(file)), false, file);
  }
});

// ── Data ─────────────────────────────────────────────────────────────────────

test("migration 0025: seven new tables only, and the hand-typed names match the schema", () => {
  const sql = read("prisma/migrations/0025_artist_studio/migration.sql");
  const tables = [
    "ArtistStudioAccess",
    "ArtistSignInCode",
    "ArtistSignInAttempt",
    "ArtistSession",
    "ArtistProfileChange",
    "ArtistAgreementAcceptance",
    "ArtistConfirmationWithdrawal",
  ];
  assert.deepEqual([...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map((match) => match[1]), tables);
  // Additive: nothing existing is altered, dropped, renamed or filled.
  for (const match of sql.matchAll(/ALTER TABLE "(\w+)"/g)) assert.ok(tables.includes(match[1]), `the migration alters ${match[1]}`);
  assert.equal(/\bDROP\b|\bRENAME\b|\bUPDATE\b|\bDELETE\b|\bINSERT\b|\bTRUNCATE\b/.test(sql.replace(/ON (DELETE|UPDATE) CASCADE/g, "")), false);
  for (const match of sql.matchAll(/REFERENCES "(\w+)"/g)) assert.equal(match[1], "CreatorProfile");
  assert.match(sql, /"status" IN \('ACTIVE', 'SUSPENDED'\)/);
  assert.match(sql, /"status" IN \('PENDING', 'APPROVED', 'DECLINED', 'WITHDRAWN'\)/);
  assert.match(sql, /CREATE UNIQUE INDEX "ArtistSession_tokenHash_key"/);
  assert.match(sql, /CREATE UNIQUE INDEX "ArtistStudioAccess_email_key"/);
  // No column anywhere for a code or a token in the clear.
  assert.equal(/"code"|"token"/.test(sql), false);
  const schema = read("prisma/schema.prisma");
  const store = read("src/lib/artists/studioStore.ts");
  for (const table of tables) {
    const model = new RegExp(`model ${table} \\{([\\s\\S]*?)\\n\\}`).exec(schema);
    assert.ok(model, `${table} is in the schema`);
    const columns = new RegExp(`CREATE TABLE "${table}" \\(([\\s\\S]*?)\\n\\);`).exec(sql)![1];
    const sqlColumns = [...columns.matchAll(/^\s+"(\w+)" /gm)].map((match) => match[1]).sort();
    const modelColumns = [...model![1].matchAll(/^\s+(\w+)\s+(String|DateTime|Int|Json|Boolean)\b/gm)].map((match) => match[1]).sort();
    assert.deepEqual(modelColumns, sqlColumns, `${table}: schema.prisma and the migration name the same columns`);
    // The store's hand-typed delegate name is the model's.
    const delegate = table[0].toLowerCase() + table.slice(1);
    assert.match(store, new RegExp(`\\| "${delegate}"|type StudioModel =\\s*\\| "${delegate}"`), delegate);
  }
  // The columns the store's shared selections name exist.
  const columnsOf = (table: string) => new RegExp(`model ${table} \\{([\\s\\S]*?)\\n\\}`).exec(schema)![1];
  const selected = (name: string) => [...new RegExp(`const ${name} = \\{([^}]*)\\} as const`).exec(store)![1].matchAll(/(\w+): true/g)].map((match) => match[1]);
  for (const [name, table] of [["ACCESS_SELECT", "ArtistStudioAccess"], ["SESSION_SELECT", "ArtistSession"], ["CHANGE_SELECT", "ArtistProfileChange"]] as const) {
    const names = selected(name);
    assert.ok(names.length > 3, name);
    for (const column of names) assert.match(columnsOf(table), new RegExp(`\\n\\s+${column}\\s`), `${table}.${column}`);
  }
});

test("before the migration, or without the secret, the studio is closed and admin says why", () => {
  assert.equal(isStudioSchemaMissing(new StudioSchemaMissingError("artistSession")), true);
  assert.equal(isStudioSchemaMissing({ code: "P2021" }), true);
  assert.equal(isStudioSchemaMissing({ code: "P2022" }), true);
  for (const other of [{ code: "P1001" }, { code: "P2002" }, new Error("The table does not exist"), null, "P2021"]) {
    assert.equal(isStudioSchemaMissing(other), false);
  }
  assert.match(STUDIO_MIGRATION_TEXT, /migration 0025/);
  // The sign-in page shows no form then; the admin pages name what is missing.
  const signIn = read("src/app/studio/sign-in/page.tsx");
  assert.match(signIn, /isStudioConfigured\(\) \? await getArtistIdentity\(\) : \(\{ status: "closed" \} as const\)/);
  assert.match(signIn, /identity\.status !== "closed" && \(await studioTablesState\(\)\) !== "missing"/);
  assert.match(signIn, /\{open \? \(\s*<StudioSignInForm/);
  const artists = read("src/app/adm/admin/(panel)/artists/page.tsx");
  for (const text of ["STUDIO_MIGRATION_TEXT", "STUDIO_SECRET_MISSING_TEXT", "STUDIO_EMAIL_MISSING_TEXT"]) assert.match(artists, new RegExp(text));
  const block = read("src/components/admin/StudioAccessBlock.tsx");
  assert.match(block, /read\.missing \? STUDIO_MIGRATION_TEXT/);
  assert.match(block, /disabled=\{!ready\}/);
  // A store read that fails for another reason is never called "missing".
  const store = read("src/lib/artists/studioStore.ts");
  assert.match(store, /return \{ ok: false, missing: isStudioSchemaMissing\(error\) \};/);
  // The public site does not depend on the studio: no shop page or layout imports it.
  for (const file of allSources(path.join(ROOT, "src", "app")).filter((name) => !name.startsWith("src/app/studio/") && !name.startsWith("src/app/api/studio/") && !name.startsWith("src/app/adm/") && !name.startsWith("src/app/api/admin/"))) {
    assert.equal(/artists\/studio(Session|Store|Auth|Page|Runtime)/.test(read(file)), false, `${file} depends on the studio`);
  }
});

// ── Words ────────────────────────────────────────────────────────────────────

test("studio words: the same keys and marks in both languages, 'bạn', and admin stays English", () => {
  for (const section of ["studio", "studioEmails"] as const) {
    const a = en[section] as Record<string, string | readonly string[]>;
    const b = vi[section] as Record<string, string | readonly string[]>;
    assert.deepEqual(Object.keys(b).sort(), Object.keys(a).sort(), section);
    for (const key of Object.keys(a)) {
      const marks = (value: string | readonly string[]) => [...String(value).matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
      assert.deepEqual(marks(b[key]), marks(a[key]), `${section}.${key}`);
      assert.equal(/quý khách/i.test(String(b[key])), false, `${section}.${key}`);
      if (Array.isArray(a[key])) assert.equal((b[key] as readonly string[]).length, (a[key] as readonly string[]).length, `${section}.${key}`);
    }
  }
  assert.match(vi.studio.codeHelp, /bạn/);
  // The admin's studio pages are English: they read no dictionary.
  for (const file of [
    "src/components/admin/StudioAccessBlock.tsx",
    "src/app/adm/admin/(panel)/artists/studio-actions.ts",
    "src/app/adm/admin/(panel)/artists/profile-changes/page.tsx",
    "src/app/adm/admin/(panel)/artists/profile-changes/[id]/page.tsx",
  ]) {
    assert.equal(/getDictionary|getSectionDictionary|@\/i18n\//.test(read(file)), false, file);
  }
  // An artist's pictures never go to an AI service from the studio or its admin queue.
  for (const file of [...STUDIO_FILES, "src/app/adm/admin/(panel)/artists/studio-actions.ts", "src/app/api/admin/artists/profile-changes/[id]/picture/route.ts"]) {
    assert.equal(/design-help|genai|gemini|openai|fal\.|translate/i.test(withoutComments(read(file))), false, `${file} reaches an AI service`);
  }
});

// ── After the independent review of stage A2 ─────────────────────────────────
//
// These run the real use cases against the store above WITH latency, so that requests sent
// together interleave between store calls, which is where the reviewer's race was.

const LAN = "lan@example.com";
const wrongOf = (code: string): string => (code === "000000" ? "111111" : "000000");
const HOUR = 60 * MINUTE;

test("M1 under load: 300 wrong guesses sent together get at most five comparisons and never sign in", async (t) => {
  const w = world(T0, { latencyMs: 5 });
  const code = (await requestSignInCode(w.deps, { email: LAN, clientIp: "203.0.113.5" })).deliver!.code;
  w.calls.length = 0;
  const results = await Promise.all(
    Array.from({ length: 300 }, (_, index) =>
      verifySignInCode(w.deps, { email: LAN, code: wrongOf(code), clientIp: `198.51.${index % 250}.${1 + (index % 200)}` })
    )
  );
  for (const result of results) assert.equal(result.ok, false);
  // A try is TAKEN before it is compared: the count on the code is the number of comparisons.
  const compared = w.codes[0].failedTries;
  const pastTheCount = w.calls.filter((name) => name === "findAccessByEmail").length;
  t.diagnostic(`300 parallel wrong guesses: ${compared} compared, ${pastTheCount} got past the hourly count`);
  assert.ok(compared <= SIGN_IN_CODE_MAX_WRONG_TRIES, `${compared} guesses were compared`);
  assert.ok(pastTheCount <= CODE_TRIES_PER_EMAIL_PER_HOUR, `${pastTheCount} tries got past the per-email cap`);
  assert.equal(w.attempts.filter((row) => row.kind === "VERIFY").length, 300, "every try is written down, also the refused ones");
  assert.equal(w.sessions.length, 0);
  // The same number spread over a quarter of a second, so that some answers are back before
  // others start: the caps bite exactly, they are never passed.
  const spread = world(T0, { latencyMs: 5 });
  const spreadCode = (await requestSignInCode(spread.deps, { email: LAN, clientIp: "203.0.113.5" })).deliver!.code;
  spread.calls.length = 0;
  await Promise.all(
    Array.from({ length: 300 }, async (_, index) => {
      await new Promise((resolve) => setTimeout(resolve, index * 0.8));
      return verifySignInCode(spread.deps, { email: LAN, code: wrongOf(spreadCode), clientIp: `198.51.${index % 250}.${1 + (index % 200)}` });
    })
  );
  const spreadCompared = spread.codes[0].failedTries;
  const spreadPast = spread.calls.filter((name) => name === "findAccessByEmail").length;
  t.diagnostic(`300 wrong guesses over 240 ms: ${spreadCompared} compared, ${spreadPast} got past the hourly count`);
  assert.ok(spreadCompared >= 1 && spreadCompared <= SIGN_IN_CODE_MAX_WRONG_TRIES, `${spreadCompared} guesses were compared`);
  assert.ok(spreadPast >= 1 && spreadPast <= CODE_TRIES_PER_EMAIL_PER_HOUR, `${spreadPast} tries got past the per-email cap`);
  assert.equal(spread.sessions.length, 0);
  // The same guesses one after the other use up exactly the five tries, no more.
  const serial = world();
  const serialCode = (await requestSignInCode(serial.deps, { email: LAN, clientIp: "203.0.113.5" })).deliver!.code;
  for (let round = 0; round < 12; round += 1) await verifySignInCode(serial.deps, { email: LAN, code: wrongOf(serialCode), clientIp: `198.51.100.${round}` });
  assert.equal(serial.codes[0].failedTries, SIGN_IN_CODE_MAX_WRONG_TRIES);
  assert.deepEqual(await verifySignInCode(serial.deps, { email: LAN, code: serialCode, clientIp: "203.0.113.5" }), { ok: false, closed: false });
  // The real store takes the try in ONE statement that also checks a try is left.
  const store = read("src/lib/artists/studioStore.ts");
  const reserve = store.slice(store.indexOf("async reserveTry("), store.indexOf("async useCode("));
  assert.match(reserve, /updateMany\(\{\s*where: \{\s*id: codeId,\s*usedAt: null,\s*invalidatedAt: null,\s*failedTries: \{ lt: SIGN_IN_CODE_MAX_WRONG_TRIES \},\s*expiresAt: \{ gt: now \},\s*\},\s*data: \{ failedTries: \{ increment: 1 \} \},/);
  assert.match(reserve, /return reserved\.count === 1;/);
  // And the use case compares only after that statement answered yes.
  const auth = read("src/lib/artists/studioAuth.ts");
  const verify = auth.slice(auth.indexOf("export async function verifySignInCode("), auth.indexOf("async function pauseAfterDeadCodes("));
  assert.ok(verify.indexOf("store.reserveTry(") < verify.indexOf("sameDigest("), "a try is reserved before the comparison");
  assert.match(verify, /if \(!access \|\| !live \|\| !reserved\) return failed;/);
  assert.equal(/addWrongTry|replaceCode/.test(auth + store), false, "the old read-then-write calls are gone");
});

test("M1 under load: 100 requests for a code sent together send at most one email, and the caps hold", async (t) => {
  const w = world(T0, { latencyMs: 5 });
  const results = await Promise.all(
    Array.from({ length: 100 }, (_, index) => requestSignInCode(w.deps, { email: LAN, clientIp: `198.51.${index}.7` }))
  );
  const emails = results.filter((result) => result.deliver).length;
  const pastTheCount = w.calls.filter((name) => name === "findAccessByEmail").length;
  t.diagnostic(`100 parallel requests: ${emails} code emails, ${pastTheCount} got past the hourly count`);
  for (const result of results) assert.equal(result.closed, false);
  assert.ok(pastTheCount <= CODE_REQUESTS_PER_EMAIL_PER_HOUR, `${pastTheCount} requests got past the per-email cap`);
  assert.ok(emails <= 1, `${emails} code emails were made`);
  assert.equal(w.codes.length, emails);
  assert.equal(w.codes.filter((row) => !row.invalidatedAt && !row.usedAt).length, emails, "the one code that was sent is the one that works");
  // Spread over a short while: exactly one email, and at most the cap gets as far as the artist's row.
  const spread = world(T0, { latencyMs: 5 });
  const spreadResults = await Promise.all(
    Array.from({ length: 100 }, async (_, index) => {
      await new Promise((resolve) => setTimeout(resolve, index * 2));
      return requestSignInCode(spread.deps, { email: LAN, clientIp: `198.51.${index}.7` });
    })
  );
  const spreadEmails = spreadResults.filter((result) => result.deliver).length;
  const spreadPast = spread.calls.filter((name) => name === "findAccessByEmail").length;
  t.diagnostic(`100 requests over 200 ms: ${spreadEmails} code emails, ${spreadPast} got past the hourly count`);
  assert.equal(spreadEmails, 1);
  assert.ok(spreadPast >= 1 && spreadPast <= CODE_REQUESTS_PER_EMAIL_PER_HOUR, `${spreadPast} requests got past the per-email cap`);
  assert.equal(spread.codes.length, 1);
  assert.equal((await verifySignInCode(spread.deps, { email: LAN, code: spreadResults.find((result) => result.deliver)!.deliver!.code, clientIp: "203.0.113.5" })).ok, true, "and that one code signs in");
  // One network address asking about many addresses: at most its own cap gets past the count.
  const v = world(T0, { latencyMs: 5 });
  await Promise.all(Array.from({ length: 60 }, (_, index) => requestSignInCode(v.deps, { email: `guess${index}@example.com`, clientIp: "192.0.2.7" })));
  assert.ok(v.calls.filter((name) => name === "findAccessByEmail").length <= CODE_REQUESTS_PER_ADDRESS_PER_HOUR);
  // The use case writes the request down BEFORE it counts, and counts with itself included.
  const auth = read("src/lib/artists/studioAuth.ts");
  const cap = auth.slice(auth.indexOf("async function overCap("), auth.indexOf("// ---------------------------------------------------------------- asking for a code"));
  assert.ok(cap.indexOf("store.recordAttempt(") < cap.indexOf("store.countAttemptsByEmail("), "written first, counted second");
  assert.match(cap, /return fromEmail > caps\.perEmail \|\| fromClient > caps\.perClient;/);
  // The real store decides "a new code or not" inside one transaction that first takes the artist's row.
  const store = read("src/lib/artists/studioStore.ts");
  const issue = store.slice(store.indexOf("async issueCode("), store.indexOf("async liveCode("));
  assert.match(issue, /return prisma\.\$transaction\(async \(tx\) => \{/);
  assert.ok(issue.indexOf('table("artistStudioAccess", tx).updateMany(') < issue.indexOf('table("artistSignInCode", tx).findFirst('), "the artist's row is taken before the recent code is looked for");
  assert.match(issue, /if \(recent\) return false;/);
});

test("M1 under load: the right code sent many times together signs in exactly once", async () => {
  // Twelve at once (under the hour's cap of fifteen tries): exactly one session.
  const w = world(T0, { latencyMs: 5 });
  const code = (await requestSignInCode(w.deps, { email: LAN, clientIp: "203.0.113.5" })).deliver!.code;
  const results = await Promise.all(Array.from({ length: 12 }, () => verifySignInCode(w.deps, { email: LAN, code, clientIp: "203.0.113.5" })));
  assert.equal(results.filter((result) => result.ok).length, 1);
  assert.equal(w.sessions.length, 1);
  assert.ok(w.codes[0].usedAt, "the code is used");
  // Twenty at once is more than the hour allows for one address: never more than one session.
  const v = world(T0, { latencyMs: 5 });
  const second = (await requestSignInCode(v.deps, { email: LAN, clientIp: "203.0.113.5" })).deliver!.code;
  const many = await Promise.all(Array.from({ length: 20 }, () => verifySignInCode(v.deps, { email: LAN, code: second, clientIp: "203.0.113.5" })));
  assert.ok(many.filter((result) => result.ok).length <= 1);
  assert.equal(v.sessions.length, many.filter((result) => result.ok).length);
});

test("M3: a request over the cap, or within a minute of a live code, changes nothing and sends nothing", async () => {
  const w = world();
  const first = (await requestSignInCode(w.deps, { email: LAN, clientIp: "203.0.113.5" })).deliver!.code;
  // Someone asks again 30 seconds later: no new code, no email, and the first code still works.
  w.advance(30_000);
  assert.deepEqual(await requestSignInCode(w.deps, { email: LAN, clientIp: "198.51.100.1" }), { closed: false, deliver: null });
  assert.equal(w.codes.length, 1);
  assert.equal(w.codes[0].invalidatedAt, null, "the live code was not killed");
  assert.equal((await verifySignInCode(w.deps, { email: LAN, code: first, clientIp: "203.0.113.5" })).ok, true);
  assert.equal(SIGN_IN_CODE_REISSUE_WAIT_MS, 60_000);

  // Five accepted requests in the hour, each more than a minute apart; the last code is live.
  const v = world();
  let live = "";
  for (let round = 0; round < CODE_REQUESTS_PER_EMAIL_PER_HOUR; round += 1) {
    v.advance(SIGN_IN_CODE_REISSUE_WAIT_MS + 1000);
    live = (await requestSignInCode(v.deps, { email: LAN, clientIp: `198.51.100.${round}` })).deliver!.code;
  }
  // The cap is reached. Any number of further requests is refused WITHOUT killing the live code.
  v.advance(2 * MINUTE);
  for (let round = 0; round < 20; round += 1) {
    assert.equal((await requestSignInCode(v.deps, { email: LAN, clientIp: `192.0.2.${round}` })).deliver, null);
  }
  assert.equal(v.codes.length, CODE_REQUESTS_PER_EMAIL_PER_HOUR);
  assert.equal(v.codes[v.codes.length - 1].invalidatedAt, null);
  assert.equal((await verifySignInCode(v.deps, { email: LAN, code: live, clientIp: "203.0.113.5" })).ok, true);
  // A code that was used up by wrong tries does not hold back a new one.
  const u = world();
  const burned = (await requestSignInCode(u.deps, { email: LAN, clientIp: "203.0.113.5" })).deliver!.code;
  for (let round = 0; round < SIGN_IN_CODE_MAX_WRONG_TRIES; round += 1) await verifySignInCode(u.deps, { email: LAN, code: wrongOf(burned), clientIp: "203.0.113.5" });
  u.advance(5_000);
  assert.ok((await requestSignInCode(u.deps, { email: LAN, clientIp: "203.0.113.5" })).deliver, "a new code right away");
});

test("L1: a known and an unknown address cost the same store calls, and both answers wait the same floor", async () => {
  const callsFor = async (email: string, prepare?: (w: World) => Promise<void>): Promise<string[]> => {
    const w = world();
    await prepare?.(w);
    w.calls.length = 0;
    assert.deepEqual(await verifySignInCode(w.deps, { email, code: "123456", clientIp: "203.0.113.5" }), { ok: false, closed: false });
    return w.calls.slice(0, 6);
  };
  const expected = ["recordAttempt", "countAttemptsByEmail", "countAttemptsByClient", "findAccessByEmail", "liveCode", "reserveTry"];
  // An address nobody has, an artist without a code, an artist with a live code (wrong guess),
  // and a suspended artist: the same six calls in the same order.
  assert.deepEqual(await callsFor("nobody@example.com"), expected);
  assert.deepEqual(await callsFor(LAN), expected);
  assert.deepEqual(
    await callsFor(LAN, async (w) => {
      const code = (await requestSignInCode(w.deps, { email: LAN, clientIp: "203.0.113.9" })).deliver!.code;
      assert.notEqual(code, "123456");
    }),
    expected
  );
  assert.deepEqual(
    await callsFor("suspended@example.com", async (w) => {
      w.access.set("artist-b", { creatorId: "artist-b", email: "suspended@example.com", status: "SUSPENDED", locale: "en" });
    }),
    expected
  );
  // The action waits the same floor before it answers, whatever the answer is.
  assert.equal(SIGN_IN_VERIFY_FLOOR_MS, SIGN_IN_REQUEST_FLOOR_MS);
  const actions = read("src/app/studio/actions.ts");
  const body = actions.slice(actions.indexOf("export async function verifyStudioCodeAction("), actions.indexOf("export async function signOutStudioAction("));
  assert.match(body, /^[^\n]*\n  const started = Date\.now\(\);/);
  const floorAt = body.indexOf("await waitUntilFloor(started, SIGN_IN_VERIFY_FLOOR_MS);");
  assert.ok(floorAt > body.indexOf("await verifySignInCode("), "the floor comes after the work");
  assert.ok(floorAt < body.indexOf("if (!result.ok) return"), "and before any answer about the code");
  assert.ok(floorAt < body.indexOf("await setStudioSessionCookie("), "also before a sign-in");
});

test("L2: three codes used up by wrong tries pause that artist's sign-in for a day; the administrator is told once and can clear it", async () => {
  const burn = async (w: World, tries: number = SIGN_IN_CODE_MAX_WRONG_TRIES) => {
    w.advance(SIGN_IN_CODE_REISSUE_WAIT_MS + 1000);
    const asked = await requestSignInCode(w.deps, { email: LAN, clientIp: "203.0.113.5" });
    assert.ok(asked.deliver, "a code was made");
    const results = [];
    for (let round = 0; round < tries; round += 1) {
      results.push(await verifySignInCode(w.deps, { email: LAN, code: wrongOf(asked.deliver!.code), clientIp: `198.51.100.${round}` }));
    }
    return { code: asked.deliver!.code, results };
  };
  const w = world();
  w.access.set("artist-b", { creatorId: "artist-b", email: "minh@example.com", status: "ACTIVE", locale: "en" });
  const first = await burn(w);
  const second = await burn(w);
  for (const result of [...first.results, ...second.results]) assert.deepEqual(result, { ok: false, closed: false }, "no pause after one or two used-up codes");
  const third = await burn(w);
  // Only the try that used up the third code carries the notice; every answer is still "failed".
  const notices = third.results.filter((result) => !result.ok && result.lock);
  assert.equal(notices.length, 1);
  const last = third.results[third.results.length - 1];
  assert.equal(SIGN_IN_LOCK_DEAD_CODES, 3);
  assert.deepEqual(last, { ok: false, closed: false, lock: { creatorId: "artist-a", until: new Date(w.deps.now().getTime() + SIGN_IN_LOCK_MS) } });
  assert.equal(SIGN_IN_LOCK_MS, DAY);
  // Paused: no code is sent (the answer is the usual one) and nothing signs in.
  w.advance(2 * MINUTE);
  assert.deepEqual(await requestSignInCode(w.deps, { email: LAN, clientIp: "203.0.113.5" }), { closed: false, deliver: null });
  assert.deepEqual(await verifySignInCode(w.deps, { email: LAN, code: third.code, clientIp: "203.0.113.5" }), { ok: false, closed: false });
  // Another artist is not affected.
  assert.ok((await requestSignInCode(w.deps, { email: "minh@example.com", clientIp: "203.0.113.80" })).deliver);
  // "Clear lock": admin's own switch. Afterwards the used-up codes are not counted again.
  assert.deepEqual(await clearStudioSignInLock(w.deps, "artist-b"), { ok: false, message: "This artist’s sign-in is not paused." });
  const cleared = await clearStudioSignInLock(w.deps, "artist-a");
  assert.equal(cleared.ok, true);
  assert.equal(w.access.get("artist-a")!.lockedUntil, null);
  w.advance(61 * MINUTE);
  const again = await requestSignInCode(w.deps, { email: LAN, clientIp: "203.0.113.5" });
  assert.ok(again.deliver, "the artist can ask again");
  assert.deepEqual(await verifySignInCode(w.deps, { email: LAN, code: wrongOf(again.deliver!.code), clientIp: "203.0.113.5" }), { ok: false, closed: false }, "one mistake does not pause again");
  assert.equal((await verifySignInCode(w.deps, { email: LAN, code: again.deliver!.code, clientIp: "203.0.113.5" })).ok, true);

  // Without the administrator, the pause ends by itself after a day.
  const v = world();
  await burn(v);
  await burn(v);
  await burn(v);
  assert.ok(v.access.get("artist-a")!.lockedUntil);
  v.advance(SIGN_IN_LOCK_MS - 10 * MINUTE);
  assert.equal((await requestSignInCode(v.deps, { email: LAN, clientIp: "203.0.113.5" })).deliver, null);
  v.advance(11 * MINUTE + HOUR);
  const later = await requestSignInCode(v.deps, { email: LAN, clientIp: "203.0.113.5" });
  assert.ok(later.deliver);
  assert.equal((await verifySignInCode(v.deps, { email: LAN, code: later.deliver!.code, clientIp: "203.0.113.5" })).ok, true);

  // The five last wrong tries sent together still set ONE pause and give ONE notice.
  const p = world(T0, { latencyMs: 5 });
  await burn(p);
  await burn(p);
  p.advance(SIGN_IN_CODE_REISSUE_WAIT_MS + 1000);
  const final = (await requestSignInCode(p.deps, { email: LAN, clientIp: "203.0.113.5" })).deliver!.code;
  const together = await Promise.all(
    Array.from({ length: SIGN_IN_CODE_MAX_WRONG_TRIES }, (_, index) => verifySignInCode(p.deps, { email: LAN, code: wrongOf(final), clientIp: `198.51.100.${index}` }))
  );
  assert.equal(together.filter((result) => !result.ok && result.lock).length, 1);
  // An address change (a new invitation) starts clean.
  assert.equal((await inviteArtistToStudio(p.deps, { artistId: "artist-a", email: "lan.new@example.com", locale: "vi", adminId: "admin-1" })).ok, true);
  assert.equal(p.access.get("artist-a")!.lockedUntil, null);

  // The notice to the administrator: English, the artist's name, how to clear it, and no code or address.
  const lines = studioLockNoticeText("Nguyễn Lan", new Date("2026-12-21T10:05:00.000Z")).join(" ");
  assert.match(STUDIO_LOCK_NOTICE_SUBJECT, /sign-in was paused/);
  assert.match(lines, /Nguyễn Lan/);
  assert.match(lines, /2026-12-21 10:05 UTC/);
  assert.match(lines, /Clear lock/);
  assert.equal(/\b\d{6}\b|@/.test(lines), false);
  assert.match(studioLockNoticeText(null, T0).join(" "), /for one artist/);
  const actions = read("src/app/studio/actions.ts");
  assert.match(actions, /if \(!result\.ok && result\.lock\) \{[\s\S]*?after\(async \(\) => \{[\s\S]*?await sendStudioLockNotice\(\{ artistName: artist\?\.displayName \?\? null, until: paused\.until \}\);/);
  // Admin: the block shows the pause and the button; the action is the administrator's.
  const block = read("src/components/admin/StudioAccessBlock.tsx");
  assert.match(block, /\{access\?\.lockedUntil && \(/);
  assert.match(block, /Clear lock/);
  const adminActions = read("src/app/adm/admin/(panel)/artists/studio-actions.ts");
  const clear = adminActions.slice(adminActions.indexOf("export async function clearStudioSignInLockFormAction("));
  assert.match(clear, /^[^\n]*\{\n  await requireAdmin\(\);/);
  // The real store sets the pause in one statement, only when none is running.
  const store = read("src/lib/artists/studioStore.ts");
  const lock = store.slice(store.indexOf("async lockSignIn("), store.indexOf("async createSession("));
  assert.match(lock, /where: \{ creatorId, OR: \[\{ signInLockedUntil: null \}, \{ signInLockedUntil: \{ lte: at \} \}\] \},/);
  assert.match(lock, /return locked\.count === 1;/);
});

test("L4: old sign-in rows are deleted a bounded batch at a time, and only the old ones", async () => {
  const w = world();
  const ago = (ms: number) => new Date(T0.getTime() - ms);
  const attempt = (at: Date) => ({ kind: "REQUEST", emailHash: "h", clientHash: null, at });
  w.attempts.push(attempt(ago(SIGN_IN_ATTEMPT_KEEP_MS + MINUTE)), attempt(ago(SIGN_IN_ATTEMPT_KEEP_MS - MINUTE)), attempt(ago(0)));
  const code = (createdAt: Date): CodeRow => ({ id: `c-${createdAt.getTime()}`, creatorId: "artist-a", codeHash: "x", failedTries: 0, expiresAt: new Date(createdAt.getTime() + SIGN_IN_CODE_TTL_MS), usedAt: null, invalidatedAt: null, createdAt });
  w.codes.push(code(ago(SIGN_IN_DEAD_ROW_KEEP_MS + DAY)), code(ago(SIGN_IN_DEAD_ROW_KEEP_MS - DAY)));
  const session = (id: string, expiresAt: Date, revokedAt: Date | null): SessionRow => ({ id, creatorId: "artist-a", tokenHash: id, createdAt: ago(40 * DAY), lastSeenAt: ago(40 * DAY), expiresAt, revokedAt });
  w.sessions.push(
    session("revoked-long-ago", ago(-DAY), ago(SIGN_IN_DEAD_ROW_KEEP_MS + DAY)),
    session("expired-long-ago", ago(SIGN_IN_DEAD_ROW_KEEP_MS + DAY), null),
    session("revoked-yesterday", ago(-DAY), ago(DAY)),
    session("expired-last-week", ago(7 * DAY), null),
    session("open", ago(-DAY), null)
  );
  assert.equal(SIGN_IN_ATTEMPT_KEEP_MS, 48 * HOUR);
  assert.equal(SIGN_IN_DEAD_ROW_KEEP_MS, 30 * DAY);
  assert.deepEqual(await cleanUpSignInRows(w.deps), { attempts: 1, codes: 1, sessions: 2 });
  assert.equal(w.attempts.length, 2);
  assert.equal(w.codes.length, 1);
  assert.deepEqual(w.sessions.map((row) => row.id).sort(), ["expired-last-week", "open", "revoked-yesterday"]);
  assert.deepEqual(await cleanUpSignInRows(w.deps), { attempts: 0, codes: 0, sessions: 0 }, "a second run finds nothing");
  // Bounded: never more than the batch asked for.
  for (let index = 0; index < 5; index += 1) w.attempts.push(attempt(ago(SIGN_IN_ATTEMPT_KEEP_MS + HOUR)));
  assert.equal((await cleanUpSignInRows(w.deps, 2)).attempts, 2);
  assert.equal((await cleanUpSignInRows(w.deps, 0)).attempts, 1, "a batch is at least one row");
  // Never throws.
  w.breakDatabase(true);
  assert.deepEqual(await cleanUpSignInRows(w.deps), { attempts: 0, codes: 0, sessions: 0 });
  // The real store reads at most `limit` ids and deletes those ids, per kind.
  const store = read("src/lib/artists/studioStore.ts");
  const sweep = store.slice(store.indexOf("async deleteOldSignInRows("), store.indexOf("async artistExists("));
  assert.match(sweep, /findMany\(\{ where, take: cut\.limit, select: \{ id: true \} \}\)/);
  assert.match(sweep, /deleteMany\(\{ where: \{ id: \{ in: rows\.map\(\(row\) => String\(row\.id\)\) \} \} \}\)/);
  assert.equal(/deleteMany\(\{ where: \{ (createdAt|revokedAt|expiresAt)/.test(sweep), false, "never a delete by date without a bound");
  // It runs after a request for a code has been answered, and on the administrator's press.
  const actions = read("src/app/studio/actions.ts");
  assert.match(actions, /after\(async \(\) => \{\s*await cleanUpSignInRows\(studioAuthDeps\(\)\);\s*\}\);/);
  const press = read("src/app/adm/admin/(panel)/custom-orders/actions.ts");
  const pressBody = press.slice(press.indexOf("export async function deleteExpiredFilesAction("));
  assert.ok(pressBody.indexOf("await requireAdmin();") < pressBody.indexOf("await runRetentionSweep();"));
  // The shared retention pass (also run daily, Wave 0b SEC-M2) clears the old sign-in rows.
  assert.match(read("src/lib/retention/retentionSweep.ts"), /await cleanUpSignInRows\(/);
});

test("L3: a confirmation the administrator took back is not restored by the artist accepting in the studio", () => {
  assert.equal(confirmationSource("applicant:artist-apply:vi@2026-12-20#abc"), "applicant");
  assert.equal(confirmationSource("artist:studio:vi@2026-12-20#abc"), "studio");
  assert.equal(confirmationSource("2026-12-19.2"), "admin");
  assert.equal(confirmationSource(null), "admin");
  // Unticking a confirmation that was on record writes the withdrawal down (who, when) in the
  // same transaction; ticking again removes it. Whether it can be written is asked BEFORE the
  // transaction, so a database without migration 0025 still saves the artist.
  const artistStore = read("src/lib/artists/artistStore.ts");
  const update = artistStore.slice(artistStore.indexOf("export async function updateArtist("), artistStore.indexOf("/** Shows or hides an artist."));
  assert.match(update, /const withdrawing = !input\.handMadeAgreed && current\.handMadeAgreedAt !== null;/);
  assert.ok(update.indexOf("await withdrawalsReady()") < update.indexOf("prisma.$transaction("), "asked before the transaction");
  assert.match(update, /await withdrawals\(tx\)\.upsert\(\{\s*where: \{ creatorId: artistId \},\s*create: \{ creatorId: artistId, withdrawnBy: adminId, withdrawnAt: now \},\s*update: \{\},/);
  assert.match(update, /\} else if \(input\.handMadeAgreed\) \{\s*await withdrawals\(tx\)\.deleteMany\(\{ where: \{ creatorId: artistId \} \}\);/);
  const ready = artistStore.slice(artistStore.indexOf("async function withdrawalsReady("), artistStore.indexOf("export interface ConfirmationWithdrawal"));
  assert.match(ready, /if \(isArtistSchemaMissing\(error\)\) return false;\s*throw error;/);
  assert.match(read("src/app/adm/admin/(panel)/artists/actions.ts"), /result = await updateArtist\(artistId, parsed\.input, new Date\(\), admin\.id\);/);
  // The studio's acceptance is always recorded, and fills the confirmation only when no withdrawal stands.
  const store = read("src/lib/artists/studioStore.ts");
  const record = store.slice(store.indexOf("export async function recordAgreement("), store.indexOf("// ---------------------------------------------------------------- profile changes"));
  const acceptedAt = record.indexOf('table("artistAgreementAcceptance", tx).create(');
  const askedAt = record.indexOf('table("artistConfirmationWithdrawal", tx).findUnique(');
  const filledAt = record.indexOf("await recordConfirmationIfNone(");
  assert.ok(acceptedAt > 0 && acceptedAt < askedAt && askedAt < filledAt);
  assert.match(record.slice(askedAt, filledAt), /if \(withdrawn\) return;/);
  // Admin says who recorded a confirmation, and when one was withdrawn and what the artist accepted since.
  const page = read("src/app/adm/admin/(panel)/artists/[id]/page.tsx");
  assert.match(page, /CONFIRMATION_SOURCE_TEXT\[confirmationSource\(artist\.handMadeAgreementVersion\)\]/);
  assert.match(page, /withdrawn by you on \$\{day\(withdrawal\.withdrawnAt\)\}/);
  assert.match(page, /the artist has since accepted version \$\{studioAgreement\.version\} on \$\{day\(studioAgreement\.acceptedAt\)\}/);
  assert.match(read("prisma/migrations/0025_artist_studio/migration.sql"), /CREATE TABLE "ArtistConfirmationWithdrawal" \(\s*"creatorId" TEXT NOT NULL,\s*"withdrawnBy" TEXT,\s*"withdrawnAt" TIMESTAMP\(3\) NOT NULL DEFAULT CURRENT_TIMESTAMP,/);
});

test("M2: only the proposal the administrator was shown is ever approved or declined", async () => {
  // The artist swaps the picture AFTER the page was drawn and BEFORE the press.
  const w = changeWorld();
  await submitProfileChange(w.deps, "artist-a", FORM, WORDS);
  await proposeProfilePicture(w.deps, "artist-a", PNG, WORDS);
  const shown = w.reviewedOf("change-1");
  const fields = proposalFields(proposalOf(w.changes[0].proposed)!);
  w.advance(MINUTE);
  await proposeProfilePicture(w.deps, "artist-a", PNG, WORDS);
  assert.equal(w.changes[0].pictureObjectKey, `${ARTIST_PICTURE_FOLDER}/file-2.webp`);
  assert.deepEqual(await approveProfileChange(w.deps, { changeId: "change-1", fields, adminId: "admin-1", reviewed: shown }), { ok: false, message: CHANGE_REPLACED_SINCE_REVIEW });
  assert.deepEqual(await declineProfileChange(w.deps, { changeId: "change-1", note: "", adminId: "admin-1", reviewed: shown }), { ok: false, message: CHANGE_REPLACED_SINCE_REVIEW });
  assert.equal(w.applied.length, 0);
  assert.equal(w.changes[0].status, "PENDING", "the change still waits");
  for (const missing of [undefined, null, "", 7, `${shown}x`]) {
    assert.equal((await approveProfileChange(w.deps, { changeId: "change-1", fields, adminId: "admin-1", reviewed: missing })).ok, false, "a press that does not say what was reviewed decides nothing");
  }
  // After a reload the page shows the new picture, and that one is approved.
  const approved = await approveProfileChange(w.deps, { changeId: "change-1", fields, adminId: "admin-1", reviewed: w.reviewedOf("change-1") });
  assert.equal(approved.ok, true);
  assert.equal(w.applied[0].picture!.objectKey, `${ARTIST_PICTURE_FOLDER}/file-2.webp`);

  // The artist swaps the picture DURING the approval: after the change set was read, before it is written.
  const v = changeWorld();
  await proposeProfilePicture(v.deps, "artist-a", PNG, WORDS);
  v.duringNextApproval(() => {
    v.changes[0].pictureObjectKey = `${ARTIST_PICTURE_FOLDER}/never-seen.webp`;
    v.changes[0].revision += 1;
  });
  assert.deepEqual(await approveProfileChange(v.deps, { changeId: "change-1", fields: {}, adminId: "admin-1", reviewed: v.reviewedOf("change-1") }), { ok: false, message: CHANGE_REPLACED_SINCE_REVIEW });
  assert.equal(v.applied.length, 0, "the unseen picture was not published");
  assert.equal(v.changes[0].status, "PENDING");

  // A picture added to a text-only change after the page was drawn: refused the same way.
  const u = changeWorld();
  await submitProfileChange(u.deps, "artist-a", FORM, WORDS);
  const textOnly = u.reviewedOf("change-1");
  await proposeProfilePicture(u.deps, "artist-a", PNG, WORDS);
  assert.equal((await approveProfileChange(u.deps, { changeId: "change-1", fields: proposalFields(proposalOf(u.changes[0].proposed)!), adminId: "admin-1", reviewed: textOnly })).ok, false);
  // New text, same picture: refused too (the corrected form started from the old text).
  const x = changeWorld();
  await submitProfileChange(x.deps, "artist-a", FORM, WORDS);
  const oldText = x.reviewedOf("change-1");
  await submitProfileChange(x.deps, "artist-a", { ...FORM, bio: "Another bio." }, WORDS);
  assert.notEqual(x.reviewedOf("change-1"), oldText);
  assert.equal((await approveProfileChange(x.deps, { changeId: "change-1", fields: FORM, adminId: "admin-1", reviewed: oldText })).ok, false);
  // Unchanged since it was shown: applied, with exactly the picture that was shown.
  const y = changeWorld();
  await proposeProfilePicture(y.deps, "artist-a", PNG, WORDS);
  assert.equal((await approveProfileChange(y.deps, { changeId: "change-1", fields: {}, adminId: "admin-1", reviewed: y.reviewedOf("change-1") })).ok, true);
  assert.deepEqual(y.applied[0].reviewed, { revision: 1, pictureObjectKey: `${ARTIST_PICTURE_FOLDER}/file-1.webp` });
  assert.equal(y.applied[0].picture!.objectKey, `${ARTIST_PICTURE_FOLDER}/file-1.webp`);

  // The value the page carries says nothing of where a file is kept, and follows every part of the row.
  const base = { id: "c", revision: 3, updatedAt: T0, proposed: { displayName: "Lan" }, pictureObjectKey: "local-private://artist-pictures/a.webp" };
  const value = profileChangeVersion(base);
  assert.match(value, /^[0-9a-f]{40}$/);
  for (const other of [{ ...base, revision: 4 }, { ...base, updatedAt: new Date(T0.getTime() + 1) }, { ...base, pictureObjectKey: null }, { ...base, proposed: { displayName: "Lan " } }, { ...base, id: "d" }]) {
    assert.notEqual(profileChangeVersion(other), value);
  }
  // Both review forms send it, and the admin actions hand it to the use cases.
  const page = read("src/app/adm/admin/(panel)/artists/profile-changes/[id]/page.tsx");
  assert.equal(page.split("<input type=\"hidden\" name={CHANGE_VERSION_FIELD} value={reviewed} />").length, 3, "in the approve form and in the decline form");
  assert.match(page, /const reviewed = profileChangeVersion\(change\);/);
  assert.equal(CHANGE_VERSION_FIELD, "reviewed");
  const adminActions = read("src/app/adm/admin/(panel)/artists/studio-actions.ts");
  assert.equal(adminActions.split("reviewed: formData.get(CHANGE_VERSION_FIELD),").length, 3);
  // The real store writes a decision only on the row as reviewed, inside the transaction, and
  // every write of the artist's raises the revision.
  const store = read("src/lib/artists/studioStore.ts");
  const apply = store.slice(store.indexOf("async applyApproved("), store.indexOf("async decline("));
  assert.match(apply, /status: "PENDING",\s*revision: approved\.reviewed\.revision,\s*pictureObjectKey: approved\.reviewed\.pictureObjectKey,/);
  assert.ok(apply.indexOf("prisma.$transaction(") < apply.indexOf("revision: approved.reviewed.revision"));
  const decline = store.slice(store.indexOf("async decline("), store.indexOf("/** Which ids of an administrator"));
  assert.match(decline, /status: "PENDING",\s*revision: decision\.reviewed\.revision,\s*pictureObjectKey: decision\.reviewed\.pictureObjectKey,/);
  const write = store.slice(store.indexOf("async function writePending("), store.indexOf("export const prismaProfileChangeStore"));
  assert.match(write, /where: \{ id: before\.id, creatorId, status: "PENDING", revision: before\.revision \},\s*data: \{ \.\.\.data, revision: \{ increment: 1 \}, updatedAt: at \},/);
  const withdraw = store.slice(store.indexOf("async withdrawPending("), store.indexOf("async applyApproved("));
  assert.match(withdraw, /revision: waiting\.revision \},/);
});
