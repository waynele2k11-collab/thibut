import "server-only";
import crypto from "node:crypto";
import prisma from "@/lib/prisma";
import { PLATFORM_CREATOR_SLUG } from "@/lib/catalog/divisions";
import { forgetArtistsLinkAnswer, recordConfirmationIfNone, writeApprovedProfile } from "./artistStore";
import { existingArtListIds, loadArtListsStrict } from "./artListStore";
import {
  PROFILE_CHANGE_STATUSES,
  type ApprovedProfile,
  type ProfileChangeStatus,
  type ProfileChangeStore,
  type ProfileProposal,
  type StoredProfileChange,
} from "./profileChange";
import {
  SIGN_IN_CODE_MAX_WRONG_TRIES,
  StudioSchemaMissingError,
  isStudioSchemaMissing,
  studioLocaleOr,
  type StudioLocale,
} from "./studio";
import type { SignInAttemptKind, StoredSignInCode, StoredStudioSession, StudioAccess, StudioAdminStore } from "./studioAuth";

/**
 * The artist studio's tables (migration 0025), named by hand so this file type-checks
 * against a database client generated before they existed. tests/artist-studio.test.ts
 * checks the names against prisma/schema.prisma.
 *
 * Nothing here reads or writes the User table to sign anyone in. The one read of User is
 * `emailInUse`, which asks whether an address already belongs to someone (the administrator,
 * for one) so that it is never given to an artist.
 *
 * Every function that takes a `creatorId` acts on that artist's rows only: the id comes from
 * the studio session (requireArtist) or from an administrator's action, never from a form.
 */

type Row = Record<string, unknown>;
interface Delegate {
  findUnique(args: Row): Promise<Row | null>;
  findFirst(args: Row): Promise<Row | null>;
  findMany(args: Row): Promise<Row[]>;
  count(args: Row): Promise<number>;
  create(args: Row): Promise<Row>;
  update(args: Row): Promise<Row>;
  updateMany(args: Row): Promise<{ count: number }>;
  deleteMany(args: Row): Promise<{ count: number }>;
  upsert(args: Row): Promise<Row>;
}
type StudioModel =
  | "artistStudioAccess"
  | "artistSignInCode"
  | "artistSignInAttempt"
  | "artistSession"
  | "artistProfileChange"
  | "artistAgreementAcceptance"
  | "artistConfirmationWithdrawal";

function table(name: StudioModel, client: unknown = prisma): Delegate {
  const found = (client as Record<string, Delegate | undefined>)[name];
  // A client generated before the model existed: the same as "the table is not there".
  if (!found) throw new StudioSchemaMissingError(name);
  return found;
}

const asDate = (value: unknown): Date => (value instanceof Date ? value : new Date(String(value)));
const asDateOrNull = (value: unknown): Date | null => (value === null || value === undefined ? null : asDate(value));

function toAccess(row: Row | null): StudioAccess | null {
  if (!row) return null;
  const status = row.status === "ACTIVE" ? "ACTIVE" : "SUSPENDED";
  return {
    creatorId: String(row.creatorId),
    email: String(row.email),
    status,
    locale: studioLocaleOr(row.locale),
    lockedUntil: asDateOrNull(row.signInLockedUntil),
    lockClearedAt: asDateOrNull(row.signInLockClearedAt),
  };
}

const ACCESS_SELECT = { creatorId: true, email: true, status: true, locale: true, signInLockedUntil: true, signInLockClearedAt: true } as const;
const SESSION_SELECT = { id: true, creatorId: true, createdAt: true, lastSeenAt: true, expiresAt: true, revokedAt: true } as const;

function toSession(row: Row | null): StoredStudioSession | null {
  if (!row) return null;
  return {
    id: String(row.id),
    creatorId: String(row.creatorId),
    createdAt: asDate(row.createdAt),
    lastSeenAt: asDate(row.lastSeenAt),
    expiresAt: asDate(row.expiresAt),
    revokedAt: asDateOrNull(row.revokedAt),
  };
}

/** Sign-in and the administrator's studio switches, on the real database. */
export const prismaStudioStore: StudioAdminStore = {
  async findAccessByEmail(email) {
    return toAccess(await table("artistStudioAccess").findUnique({ where: { email }, select: ACCESS_SELECT }));
  },
  async findAccessByCreator(creatorId) {
    return toAccess(await table("artistStudioAccess").findUnique({ where: { creatorId }, select: ACCESS_SELECT }));
  },
  // Written first, counted second (see overCap in studioAuth.ts): the counts include the
  // caller's own row, so the caps hold for requests that arrive together.
  async recordAttempt(attempt) {
    await table("artistSignInAttempt").create({
      data: { kind: attempt.kind, emailHash: attempt.emailHash, clientHash: attempt.clientHash, createdAt: attempt.at },
      select: { id: true },
    });
  },
  countAttemptsByEmail(kind: SignInAttemptKind, emailHash, since) {
    return table("artistSignInAttempt").count({ where: { kind, emailHash, createdAt: { gte: since } } });
  },
  countAttemptsByClient(kind: SignInAttemptKind, clientHash, since) {
    return table("artistSignInAttempt").count({ where: { kind, clientHash, createdAt: { gte: since } } });
  },
  async issueCode(creatorId, code, notIfIssuedAfter) {
    return prisma.$transaction(async (tx) => {
      // This write takes the artist's access row for the length of the transaction, so two
      // requests for one artist are decided one after the other: the second waits here, and
      // then sees the code the first one stored.
      const turn = await table("artistStudioAccess", tx).updateMany({
        where: { creatorId, status: "ACTIVE" },
        data: { updatedAt: code.createdAt },
      });
      if (turn.count !== 1) return false;
      const recent = await table("artistSignInCode", tx).findFirst({
        where: {
          creatorId,
          usedAt: null,
          invalidatedAt: null,
          failedTries: { lt: SIGN_IN_CODE_MAX_WRONG_TRIES },
          createdAt: { gt: notIfIssuedAfter },
          expiresAt: { gt: code.createdAt },
        },
        select: { id: true },
      });
      if (recent) return false;
      await table("artistSignInCode", tx).updateMany({
        where: { creatorId, usedAt: null, invalidatedAt: null },
        data: { invalidatedAt: code.createdAt },
      });
      await table("artistSignInCode", tx).create({
        data: { id: code.id, creatorId, codeHash: code.codeHash, createdAt: code.createdAt, expiresAt: code.expiresAt },
        select: { id: true },
      });
      return true;
    });
  },
  async liveCode(creatorId): Promise<StoredSignInCode | null> {
    const row = await table("artistSignInCode").findFirst({
      where: { creatorId, usedAt: null, invalidatedAt: null },
      orderBy: { createdAt: "desc" },
      select: { id: true, codeHash: true, failedTries: true, expiresAt: true },
    });
    if (!row) return null;
    return { id: String(row.id), codeHash: String(row.codeHash), failedTries: Number(row.failedTries), expiresAt: asDate(row.expiresAt) };
  },
  async reserveTry(codeId, now) {
    // ONE statement: the database takes the row, checks that a try is left and counts it, so
    // of any number of guesses sent together at most five are ever compared.
    const reserved = await table("artistSignInCode").updateMany({
      where: {
        id: codeId,
        usedAt: null,
        invalidatedAt: null,
        failedTries: { lt: SIGN_IN_CODE_MAX_WRONG_TRIES },
        expiresAt: { gt: now },
      },
      data: { failedTries: { increment: 1 } },
    });
    return reserved.count === 1;
  },
  async useCode(codeId, at) {
    const used = await table("artistSignInCode").updateMany({
      where: { id: codeId, usedAt: null, invalidatedAt: null },
      data: { usedAt: at },
    });
    return used.count === 1;
  },
  async killCodes(creatorId, at) {
    await table("artistSignInCode").updateMany({ where: { creatorId, usedAt: null, invalidatedAt: null }, data: { invalidatedAt: at } });
  },
  countCodesKilledByTries(creatorId, since) {
    return table("artistSignInCode").count({
      where: { creatorId, usedAt: null, failedTries: { gte: SIGN_IN_CODE_MAX_WRONG_TRIES }, createdAt: { gte: since } },
    });
  },
  async lockSignIn(creatorId, until, at) {
    // One statement, and only when no pause is running: of several wrong tries that arrive
    // together exactly one sets the pause (and so exactly one notice goes to the administrator).
    const locked = await table("artistStudioAccess").updateMany({
      where: { creatorId, OR: [{ signInLockedUntil: null }, { signInLockedUntil: { lte: at } }] },
      data: { signInLockedUntil: until, signInLockedAt: at },
    });
    return locked.count === 1;
  },
  async createSession(session) {
    await table("artistSession").create({
      data: {
        id: session.id,
        creatorId: session.creatorId,
        tokenHash: session.tokenHash,
        createdAt: session.createdAt,
        lastSeenAt: session.createdAt,
        expiresAt: session.expiresAt,
      },
      select: { id: true },
    });
  },
  async findSession(tokenHash) {
    return toSession(await table("artistSession").findUnique({ where: { tokenHash }, select: SESSION_SELECT }));
  },
  async touchSession(sessionId, at) {
    await table("artistSession").updateMany({ where: { id: sessionId, revokedAt: null }, data: { lastSeenAt: at } });
  },
  async revokeSession(sessionId, creatorId, at) {
    await table("artistSession").updateMany({ where: { id: sessionId, creatorId, revokedAt: null }, data: { revokedAt: at } });
  },
  async revokeAllSessions(creatorId, at) {
    const ended = await table("artistSession").updateMany({ where: { creatorId, revokedAt: null }, data: { revokedAt: at } });
    return ended.count;
  },
  async noteSignIn(creatorId, at) {
    await table("artistStudioAccess").updateMany({ where: { creatorId }, data: { lastSignInAt: at } });
  },
  async deleteOldSignInRows(cut) {
    // Each kind: the ids of at most `limit` old rows, then those rows. Never an unbounded delete.
    const batch = async (name: "artistSignInAttempt" | "artistSignInCode" | "artistSession", where: Row): Promise<number> => {
      const rows = await table(name).findMany({ where, take: cut.limit, select: { id: true } });
      if (rows.length === 0) return 0;
      const gone = await table(name).deleteMany({ where: { id: { in: rows.map((row) => String(row.id)) } } });
      return gone.count;
    };
    const attempts = await batch("artistSignInAttempt", { createdAt: { lt: cut.attemptsBefore } });
    // A code lives ten minutes: one made thirty days ago is long dead, used or not.
    const codes = await batch("artistSignInCode", { createdAt: { lt: cut.deadBefore } });
    const sessions = await batch("artistSession", { OR: [{ revokedAt: { lt: cut.deadBefore } }, { expiresAt: { lt: cut.deadBefore } }] });
    return { attempts, codes, sessions };
  },

  async artistExists(creatorId) {
    const row = await prisma.creatorProfile.findUnique({ where: { id: creatorId }, select: { slug: true } });
    if (!row || row.slug === PLATFORM_CREATOR_SLUG) return false;
    const detail = (prisma as unknown as { artistDetail?: Delegate }).artistDetail;
    if (!detail) return false;
    return (await detail.findUnique({ where: { creatorId }, select: { creatorId: true } })) !== null;
  },
  async emailInUse(email, exceptCreatorId) {
    const other = await table("artistStudioAccess").findUnique({ where: { email }, select: { creatorId: true } });
    if (other && String(other.creatorId) !== exceptCreatorId) return true;
    // Any User row with this address at all: the administrator's is one. Artists' own User
    // rows have no email, so this can never be the artist themself.
    const user = await prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true } });
    return user !== null;
  },
  async saveAccess(access) {
    await table("artistStudioAccess").upsert({
      where: { creatorId: access.creatorId },
      create: {
        creatorId: access.creatorId,
        email: access.email,
        status: "ACTIVE",
        locale: access.locale,
        invitedBy: access.adminId,
        invitedAt: access.at,
        invitationsSent: 1,
      },
      update: {
        email: access.email,
        status: "ACTIVE",
        locale: access.locale,
        invitedBy: access.adminId,
        invitedAt: access.at,
        invitationsSent: { increment: 1 },
        suspendedAt: null,
      },
      select: { creatorId: true },
    });
  },
  async suspendAccess(creatorId, at) {
    const changed = await table("artistStudioAccess").updateMany({ where: { creatorId }, data: { status: "SUSPENDED", suspendedAt: at } });
    return changed.count > 0;
  },
  async clearSignInLock(creatorId, at) {
    const cleared = await table("artistStudioAccess").updateMany({
      where: { creatorId, signInLockedUntil: { not: null } },
      data: { signInLockedUntil: null, signInLockClearedAt: at },
    });
    return cleared.count > 0;
  },
};

// ---------------------------------------------------------------- the artist's own view

export interface StudioSessionSummary {
  id: string;
  createdAt: Date;
  lastSeenAt: Date;
  current: boolean;
}

/** The artist's open sessions, newest first. Only ever this artist's own. */
export async function listOpenSessions(creatorId: string, currentSessionId: string, now: Date): Promise<StudioSessionSummary[]> {
  const rows = await table("artistSession").findMany({
    where: { creatorId, revokedAt: null, expiresAt: { gt: now } },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { id: true, createdAt: true, lastSeenAt: true },
  });
  return rows.map((row) => ({
    id: String(row.id),
    createdAt: asDate(row.createdAt),
    lastSeenAt: asDate(row.lastSeenAt),
    current: String(row.id) === currentSessionId,
  }));
}

export interface AgreementAcceptance {
  version: string;
  locale: StudioLocale;
  acceptedAt: Date;
}

/** The artist's newest acceptance of the agreement, or null. */
export async function latestAgreement(creatorId: string): Promise<AgreementAcceptance | null> {
  const row = await table("artistAgreementAcceptance").findFirst({
    where: { creatorId },
    orderBy: { acceptedAt: "desc" },
    select: { version: true, locale: true, acceptedAt: true },
  });
  return row ? { version: String(row.version), locale: studioLocaleOr(row.locale), acceptedAt: asDate(row.acceptedAt) } : null;
}

/**
 * Records that the artist accepted the agreement, and makes it their recorded confirmation
 * when none is on record yet (recordConfirmationIfNone). One transaction.
 */
export async function recordAgreement(acceptance: {
  creatorId: string;
  version: string;
  locale: StudioLocale;
  sentences: string[];
  sessionId: string;
  at: Date;
}): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await table("artistAgreementAcceptance", tx).create({
      data: {
        id: crypto.randomUUID(),
        creatorId: acceptance.creatorId,
        version: acceptance.version,
        locale: acceptance.locale,
        sentences: acceptance.sentences,
        sessionId: acceptance.sessionId,
        acceptedAt: acceptance.at,
      },
      select: { id: true },
    });
    // The acceptance is always kept. It becomes the artist's recorded confirmation only when
    // none is on record AND the administrator has not withdrawn the confirmation on purpose
    // (review of stage A2, L3): then it waits for the administrator to tick the box again.
    const withdrawn = await table("artistConfirmationWithdrawal", tx).findUnique({
      where: { creatorId: acceptance.creatorId },
      select: { creatorId: true },
    });
    if (withdrawn) return;
    await recordConfirmationIfNone(acceptance.creatorId, acceptance.at, `artist:${acceptance.version}`, tx);
  });
}

// ---------------------------------------------------------------- profile changes

const CHANGE_SELECT = {
  id: true,
  creatorId: true,
  status: true,
  proposed: true,
  pictureObjectKey: true,
  declineNote: true,
  revision: true,
  createdAt: true,
  updatedAt: true,
} as const;

function toChange(row: Row | null): StoredProfileChange | null {
  if (!row) return null;
  const status = (PROFILE_CHANGE_STATUSES as readonly string[]).includes(String(row.status))
    ? (String(row.status) as ProfileChangeStatus)
    : "WITHDRAWN";
  return {
    id: String(row.id),
    creatorId: String(row.creatorId),
    status,
    proposed: row.proposed ?? null,
    pictureObjectKey: typeof row.pictureObjectKey === "string" ? row.pictureObjectKey : null,
    declineNote: typeof row.declineNote === "string" ? row.declineNote : null,
    revision: Number.isInteger(row.revision) ? Number(row.revision) : 1,
    createdAt: asDate(row.createdAt),
    updatedAt: asDate(row.updatedAt),
  };
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

/** How often a write is tried again when the waiting row changed under it. */
const PENDING_WRITE_TRIES = 4;

/**
 * Updates the artist's waiting change set, or makes one, and returns the row as it was just
 * before (null when it was made new).
 *
 * Every write names the revision it read and adds one to it, so it only lands on the row it
 * looked at: of two writes at the same moment one lands and the other reads again. That is
 * what makes "the file this write replaced" exact (no proposed picture is left behind
 * unrecorded), and it is the number the administrator's review is held to (review M2). The
 * database allows one waiting row per artist (a partial unique index), so two first sends at
 * the same moment end as one row.
 */
async function writePending(creatorId: string, data: Row, at: Date): Promise<StoredProfileChange | null> {
  const changes = table("artistProfileChange");
  for (let attempt = 0; attempt < PENDING_WRITE_TRIES; attempt += 1) {
    const before = toChange(await changes.findFirst({ where: { creatorId, status: "PENDING" }, select: CHANGE_SELECT }));
    if (before) {
      const updated = await changes.updateMany({
        where: { id: before.id, creatorId, status: "PENDING", revision: before.revision },
        data: { ...data, revision: { increment: 1 }, updatedAt: at },
      });
      if (updated.count === 1) return before;
      continue;
    }
    try {
      await changes.create({
        data: { id: crypto.randomUUID(), creatorId, status: "PENDING", ...data, revision: 1, createdAt: at, updatedAt: at },
        select: { id: true },
      });
      return null;
    } catch (error: unknown) {
      // Another send made the waiting row a moment ago: read it and write into it.
      if (!isUniqueViolation(error)) throw error;
    }
  }
  throw new Error("The waiting profile change kept changing; nothing was written");
}

export const prismaProfileChangeStore: ProfileChangeStore = {
  async loadPending(creatorId) {
    return toChange(await table("artistProfileChange").findFirst({ where: { creatorId, status: "PENDING" }, select: CHANGE_SELECT }));
  },
  async loadById(changeId) {
    return toChange(await table("artistProfileChange").findUnique({ where: { id: changeId }, select: CHANGE_SELECT }));
  },
  async visibleListIds(ids) {
    const lists = await loadArtListsStrict();
    if (!lists) return { styleIds: [], specialtyIds: [] };
    const styles = new Set(lists.styles.map((value) => value.id));
    const specialties = new Set(lists.specialties.map((value) => value.id));
    return {
      styleIds: ids.styleIds.filter((id) => styles.has(id)),
      specialtyIds: ids.specialtyIds.filter((id) => specialties.has(id)),
    };
  },
  async savePendingText(creatorId, proposal: ProfileProposal, at) {
    await writePending(creatorId, { proposed: proposal }, at);
  },
  async savePendingPicture(creatorId, objectKey, at) {
    const before = await writePending(creatorId, { pictureObjectKey: objectKey }, at);
    return before?.pictureObjectKey ?? null;
  },
  async withdrawPending(creatorId, at) {
    const changes = table("artistProfileChange");
    for (let attempt = 0; attempt < PENDING_WRITE_TRIES; attempt += 1) {
      const waiting = toChange(await changes.findFirst({ where: { creatorId, status: "PENDING" }, select: CHANGE_SELECT }));
      if (!waiting) return null;
      // Only the row as it was read: a picture proposed in the same moment is not lost unrecorded.
      const done = await changes.updateMany({
        where: { id: waiting.id, creatorId, status: "PENDING", revision: waiting.revision },
        data: { status: "WITHDRAWN", pictureObjectKey: null, revision: { increment: 1 }, decidedAt: at, updatedAt: at },
      });
      if (done.count === 1) return { pictureObjectKey: waiting.pictureObjectKey };
    }
    throw new Error("The waiting profile change kept changing; nothing was withdrawn");
  },
  async applyApproved(approved: ApprovedProfile) {
    class NoStyle extends Error {}
    class NotAsReviewed extends Error {}
    try {
      const replacedPictureKey = await prisma.$transaction(async (tx) => {
        // The change set must still be waiting AND be exactly the one the administrator was
        // shown (same revision, same proposed picture) at the moment it is written: decided
        // once, by one press, on what was reviewed (review M2).
        const taken = await table("artistProfileChange", tx).updateMany({
          where: {
            id: approved.changeId,
            creatorId: approved.creatorId,
            status: "PENDING",
            revision: approved.reviewed.revision,
            pictureObjectKey: approved.reviewed.pictureObjectKey,
          },
          data: {
            status: "APPROVED",
            decidedBy: approved.adminId,
            decidedAt: approved.at,
            updatedAt: approved.at,
            revision: { increment: 1 },
            // What was approved is what is kept on record (the administrator may have corrected it).
            ...(approved.proposal ? { proposed: approved.proposal } : {}),
            pictureObjectKey: null,
          },
        });
        if (taken.count !== 1) throw new NotAsReviewed();
        const written = await writeApprovedProfile(approved.creatorId, approved.proposal, approved.picture, tx);
        if (!written.ok) throw new NoStyle();
        return written.replacedPictureKey;
      });
      forgetArtistsLinkAnswer();
      return { ok: true as const, replacedPictureKey };
    } catch (error: unknown) {
      if (error instanceof NoStyle) return { ok: false as const, reason: "no-style" as const };
      if (error instanceof NotAsReviewed) {
        // Still waiting means the artist replaced it after it was read; otherwise it was decided or withdrawn.
        const now = toChange(await table("artistProfileChange").findUnique({ where: { id: approved.changeId }, select: CHANGE_SELECT }));
        return { ok: false as const, reason: now && now.status === "PENDING" ? ("changed" as const) : ("not-pending" as const) };
      }
      throw error;
    }
  },
  async decline(decision) {
    const changes = table("artistProfileChange");
    const done = await changes.updateMany({
      where: {
        id: decision.changeId,
        status: "PENDING",
        revision: decision.reviewed.revision,
        pictureObjectKey: decision.reviewed.pictureObjectKey,
      },
      data: {
        status: "DECLINED",
        declineNote: decision.note,
        decidedBy: decision.adminId,
        decidedAt: decision.at,
        updatedAt: decision.at,
        revision: { increment: 1 },
        pictureObjectKey: null,
      },
    });
    if (done.count === 1) return { ok: true as const };
    const now = toChange(await changes.findUnique({ where: { id: decision.changeId }, select: CHANGE_SELECT }));
    return { ok: false as const, reason: now && now.status === "PENDING" ? ("changed" as const) : ("not-pending" as const) };
  },
};

/** Which ids of an administrator's corrected form exist in the lists (hidden ones count for him). */
export async function existingListIds(ids: { styleIds: string[]; specialtyIds: string[] }): Promise<{ styleIds: string[]; specialtyIds: string[] }> {
  const chosen = await existingArtListIds(ids);
  return { styleIds: chosen.styles.map((value) => value.id), specialtyIds: chosen.specialties.map((value) => value.id) };
}

// ---------------------------------------------------------------- admin reads

export interface AdminStudioAccess {
  email: string;
  status: "ACTIVE" | "SUSPENDED";
  locale: StudioLocale;
  invitedAt: Date;
  invitationsSent: number;
  lastSignInAt: Date | null;
  openSessions: number;
  agreement: AgreementAcceptance | null;
  /** Sign-in is paused until then (three codes used up by wrong tries), or null. */
  lockedUntil: Date | null;
  lockedAt: Date | null;
}

export type AdminStudioRead =
  | { ok: true; access: AdminStudioAccess | null; agreement: AgreementAcceptance | null }
  | { ok: false; missing: boolean };

/** One artist's studio access as the admin page shows it. Says when it could not be read. */
export async function loadStudioAccessForAdmin(creatorId: string, now: Date): Promise<AdminStudioRead> {
  try {
    const row = await table("artistStudioAccess").findUnique({
      where: { creatorId },
      select: {
        email: true,
        status: true,
        locale: true,
        invitedAt: true,
        invitationsSent: true,
        lastSignInAt: true,
        signInLockedUntil: true,
        signInLockedAt: true,
      },
    });
    const agreement = await latestAgreement(creatorId);
    if (!row) return { ok: true, access: null, agreement };
    const openSessions = await table("artistSession").count({ where: { creatorId, revokedAt: null, expiresAt: { gt: now } } });
    return {
      ok: true,
      agreement,
      access: {
        email: String(row.email),
        status: row.status === "ACTIVE" ? "ACTIVE" : "SUSPENDED",
        locale: studioLocaleOr(row.locale),
        invitedAt: asDate(row.invitedAt),
        invitationsSent: Number(row.invitationsSent),
        lastSignInAt: asDateOrNull(row.lastSignInAt),
        openSessions,
        agreement,
        lockedUntil: (() => {
          const until = asDateOrNull(row.signInLockedUntil);
          return until && until.getTime() > now.getTime() ? until : null;
        })(),
        lockedAt: asDateOrNull(row.signInLockedAt),
      },
    };
  } catch (error: unknown) {
    return { ok: false, missing: isStudioSchemaMissing(error) };
  }
}

export interface AdminProfileChangeSummary {
  id: string;
  creatorId: string;
  artistName: string;
  hasText: boolean;
  hasPicture: boolean;
  updatedAt: Date;
}

export type AdminProfileChangesRead = { ok: true; changes: AdminProfileChangeSummary[] } | { ok: false; missing: boolean };

/** The waiting change sets, oldest first, for Admin, Artists, Profile changes. */
export async function loadProfileChangesForAdmin(): Promise<AdminProfileChangesRead> {
  try {
    const rows = await table("artistProfileChange").findMany({
      where: { status: "PENDING" },
      orderBy: { updatedAt: "asc" },
      take: 200,
      select: { ...CHANGE_SELECT, creator: { select: { displayName: true } } },
    });
    return {
      ok: true,
      changes: rows.map((row) => ({
        id: String(row.id),
        creatorId: String(row.creatorId),
        artistName: String((row.creator as { displayName?: unknown } | null)?.displayName ?? ""),
        hasText: row.proposed !== null && row.proposed !== undefined,
        hasPicture: typeof row.pictureObjectKey === "string" && row.pictureObjectKey.length > 0,
        updatedAt: asDate(row.updatedAt),
      })),
    };
  } catch (error: unknown) {
    return { ok: false, missing: isStudioSchemaMissing(error) };
  }
}

/** How many change sets wait, or null when that cannot be told. */
export async function countPendingProfileChanges(): Promise<number | null> {
  try {
    return await table("artistProfileChange").count({ where: { status: "PENDING" } });
  } catch {
    return null;
  }
}

/** The address an approved application was sent from, to prefill the invitation; null when there is none. */
export async function applicationContactFor(creatorId: string): Promise<{ email: string; locale: StudioLocale } | null> {
  try {
    const applications = (prisma as unknown as { artistApplication?: Delegate }).artistApplication;
    if (!applications) return null;
    const row = await applications.findFirst({
      where: { approvedCreatorId: creatorId, status: "APPROVED" },
      orderBy: { decidedAt: "desc" },
      select: { email: true, locale: true },
    });
    return row && typeof row.email === "string" ? { email: row.email, locale: studioLocaleOr(row.locale) } : null;
  } catch {
    return null;
  }
}

/**
 * Whether the studio's tables are there (migration 0025_artist_studio). The sign-in page and
 * Admin, Artists ask this, so a deployment that runs before the migration says "not open"
 * instead of offering a form that can never work. "unknown" when the database did not answer.
 */
export async function studioTablesState(): Promise<"ready" | "missing" | "unknown"> {
  try {
    await table("artistStudioAccess").count({ where: { creatorId: "" } });
    await table("artistProfileChange").count({ where: { id: "" } });
    return "ready";
  } catch (error: unknown) {
    return isStudioSchemaMissing(error) ? "missing" : "unknown";
  }
}
