import "server-only";
/**
 * Prisma persistence for artist work submissions (migration 0026; Wave 1 / Stage B).
 *
 * Missing migration 0026 throws WorkSubmissionSchemaMissingError (which
 * isWorkSubmissionSchemaMissing recognises). All security checks (`isConfirmationWithdrawn`,
 * `knownArtListIds`) fail closed on non-schema database outages (W1-M1, W1-L3).
 */
import prisma from "@/lib/prisma";
import { isArtListsMissing } from "./artLists";
import { isArtistSchemaMissing } from "./artist";
import { isStudioSchemaMissing } from "./studio";
import {
  WorkSubmissionSchemaMissingError,
  isWorkSubmissionSchemaMissing,
  sanitiseArtIds,
  workMediaCodesOf,
  type OptimisticWriteResult,
  type StoredWorkEvent,
  type StoredWorkSubmission,
  type WorkEventKind,
  type WorkFileKind,
  type WorkSubmissionStatus,
  type WorkSubmissionStore,
} from "./workSubmission";

interface WorkSubmissionRow {
  id: string;
  creatorId: string;
  status: string;
  revision: number;
  title: string;
  titleVi: string | null;
  description: string | null;
  descriptionVi: string | null;
  styleIds: string[];
  specialtyIds: string[];
  requestedMediaCodes: string[];
  artworkObjectKey: string | null;
  artworkMimeType: string | null;
  artworkSha256: string | null;
  artworkWidth: number | null;
  artworkHeight: number | null;
  artworkBytes: number | null;
  proofObjectKey: string | null;
  proofMimeType: string | null;
  proofSha256: string | null;
  proofBytes: number | null;
  declarationVersion: string | null;
  declarationAcceptedAt: Date | null;
  submittedAt: Date | null;
  reviewNote: string | null;
  decidedBy: string | null;
  decidedAt: Date | null;
  designId: string | null;
  withdrawnAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface WorkEventRow {
  id: string;
  submissionId: string;
  kind: string;
  actorKind: string;
  actorId: string;
  revision: number;
  note: string | null;
  createdAt: Date;
}

function toStored(row: WorkSubmissionRow): StoredWorkSubmission {
  return {
    ...row,
    status: row.status as WorkSubmissionStatus,
    styleIds: sanitiseArtIds(row.styleIds),
    specialtyIds: sanitiseArtIds(row.specialtyIds),
    requestedMediaCodes: workMediaCodesOf(row.requestedMediaCodes),
  };
}

function toStoredEvent(row: WorkEventRow): StoredWorkEvent {
  return {
    ...row,
    kind: row.kind as WorkEventKind,
    actorKind: row.actorKind === "ADMIN" ? "ADMIN" : "ARTIST",
  };
}

function ensureDelegate(): void {
  const client = prisma as unknown as Record<string, unknown>;
  if (!client.artistWorkSubmission || !client.artistWorkSubmissionEvent) {
    throw new WorkSubmissionSchemaMissingError("ArtistWorkSubmission");
  }
}

export interface AdminWorkQueueRow {
  submission: StoredWorkSubmission;
  artistName: string;
  artistSlug: string;
  handMadeAgreed: boolean;
}

export const prismaWorkSubmissionStore: WorkSubmissionStore = {
  async createDraft(input) {
    ensureDelegate();
    const row = await prisma.$transaction(async (tx) => {
      const created = await tx.artistWorkSubmission.create({
        data: {
          creatorId: input.creatorId,
          status: "DRAFT",
          revision: 1,
          title: input.fields.title,
          titleVi: input.fields.titleVi,
          description: input.fields.description,
          descriptionVi: input.fields.descriptionVi,
          styleIds: input.fields.styleIds,
          specialtyIds: input.fields.specialtyIds,
          requestedMediaCodes: input.fields.requestedMediaCodes,
          createdAt: input.at,
          updatedAt: input.at,
        },
      });
      await tx.artistWorkSubmissionEvent.create({
        data: {
          submissionId: created.id,
          kind: "CREATED",
          actorKind: "ARTIST",
          actorId: input.creatorId,
          revision: 1,
          createdAt: input.at,
        },
      });
      return created;
    });
    return toStored(row);
  },

  async loadForCreator(submissionId, creatorId) {
    ensureDelegate();
    const row = await prisma.artistWorkSubmission.findFirst({
      where: { id: submissionId, creatorId },
    });
    return row ? toStored(row) : null;
  },

  async listForCreator(creatorId) {
    ensureDelegate();
    const rows = await prisma.artistWorkSubmission.findMany({
      where: { creatorId },
      orderBy: [{ updatedAt: "desc" }],
      take: 100,
    });
    return rows.map(toStored);
  },

  async loadById(submissionId) {
    ensureDelegate();
    const row = await prisma.artistWorkSubmission.findUnique({
      where: { id: submissionId },
    });
    return row ? toStored(row) : null;
  },

  async listEvents(submissionId) {
    ensureDelegate();
    const rows = await prisma.artistWorkSubmissionEvent.findMany({
      where: { submissionId },
      orderBy: [{ createdAt: "desc" }],
      take: 50,
    });
    return rows.map(toStoredEvent);
  },

  async knownArtListIds(kind, ids, options = {}) {
    const clean = sanitiseArtIds(ids);
    if (clean.length === 0) return [];
    const client = prisma as unknown as {
      artStyleOption?: { findMany: (args: unknown) => Promise<Array<{ id: string }>> };
      artSpecialtyOption?: { findMany: (args: unknown) => Promise<Array<{ id: string }>> };
    };
    const delegate = kind === "STYLE" ? client.artStyleOption : client.artSpecialtyOption;
    if (!delegate) return [];
    try {
      const rows = await delegate.findMany({
        where: {
          id: { in: clean },
          ...(options.includeHidden ? {} : { hidden: false }),
        },
        select: { id: true },
      });
      const found = new Set(rows.map((r) => r.id));
      return clean.filter((id) => found.has(id));
    } catch (error: unknown) {
      // Only treat missing migration 0023 as empty; rethrow real DB outages (W1-L3).
      if (isArtListsMissing(error)) return [];
      throw error;
    }
  },

  async isConfirmationWithdrawn(creatorId) {
    const client = prisma as unknown as {
      artistConfirmationWithdrawal?: { findUnique: (args: unknown) => Promise<{ creatorId: string } | null> };
    };
    if (!client.artistConfirmationWithdrawal) return false;
    try {
      const row = await client.artistConfirmationWithdrawal.findUnique({
        where: { creatorId },
        select: { creatorId: true },
      });
      return row !== null;
    } catch (error: unknown) {
      // Fail CLOSED on real DB errors; only tolerate missing migration 0025 (W1-M1).
      if (isStudioSchemaMissing(error) || isArtistSchemaMissing(error)) return false;
      throw error;
    }
  },

  async updateDraft(input): Promise<OptimisticWriteResult<StoredWorkSubmission>> {
    ensureDelegate();
    return prisma.$transaction(async (tx) => {
      const current = await tx.artistWorkSubmission.findFirst({
        where: { id: input.submissionId, creatorId: input.creatorId },
        select: { status: true, revision: true },
      });
      if (!current) return { ok: false, reason: "not-found" };
      if (current.status !== "DRAFT" && current.status !== "CHANGES_REQUESTED") {
        return { ok: false, reason: "not-editable" };
      }
      if (current.revision !== input.expectedRevision) {
        return { ok: false, reason: "changed" };
      }

      const nextRev = input.expectedRevision + 1;
      const updated = await tx.artistWorkSubmission.updateMany({
        where: {
          id: input.submissionId,
          creatorId: input.creatorId,
          status: { in: ["DRAFT", "CHANGES_REQUESTED"] },
          revision: input.expectedRevision,
        },
        data: {
          title: input.fields.title,
          titleVi: input.fields.titleVi,
          description: input.fields.description,
          descriptionVi: input.fields.descriptionVi,
          styleIds: input.fields.styleIds,
          specialtyIds: input.fields.specialtyIds,
          requestedMediaCodes: input.fields.requestedMediaCodes,
          revision: nextRev,
          updatedAt: input.at,
        },
      });
      if (updated.count === 0) return { ok: false, reason: "changed" };
      await tx.artistWorkSubmissionEvent.create({
        data: {
          submissionId: input.submissionId,
          kind: "UPDATED",
          actorKind: "ARTIST",
          actorId: input.creatorId,
          revision: nextRev,
          createdAt: input.at,
        },
      });
      const fresh = await tx.artistWorkSubmission.findUnique({ where: { id: input.submissionId } });
      return fresh ? { ok: true, value: toStored(fresh) } : { ok: false, reason: "not-found" };
    });
  },

  async attachFile(input): Promise<OptimisticWriteResult<{ submission: StoredWorkSubmission; replacedKey: string | null }>> {
    ensureDelegate();
    return prisma.$transaction(async (tx) => {
      const current = await tx.artistWorkSubmission.findFirst({
        where: { id: input.submissionId, creatorId: input.creatorId },
        select: { status: true, revision: true, artworkObjectKey: true, proofObjectKey: true },
      });
      if (!current) return { ok: false, reason: "not-found" };
      if (current.status !== "DRAFT" && current.status !== "CHANGES_REQUESTED") {
        return { ok: false, reason: "not-editable" };
      }
      if (current.revision !== input.expectedRevision) {
        return { ok: false, reason: "changed" };
      }

      const nextRev = input.expectedRevision + 1;
      const fileData =
        input.kind === "artwork"
          ? {
              artworkObjectKey: input.file.objectKey,
              artworkMimeType: input.file.mimeType,
              artworkSha256: input.file.sha256,
              artworkWidth: input.file.width,
              artworkHeight: input.file.height,
              artworkBytes: input.file.byteLength,
            }
          : {
              proofObjectKey: input.file.objectKey,
              proofMimeType: input.file.mimeType,
              proofSha256: input.file.sha256,
              proofBytes: input.file.byteLength,
            };

      const updated = await tx.artistWorkSubmission.updateMany({
        where: {
          id: input.submissionId,
          creatorId: input.creatorId,
          status: { in: ["DRAFT", "CHANGES_REQUESTED"] },
          revision: input.expectedRevision,
        },
        data: {
          ...fileData,
          revision: nextRev,
          updatedAt: input.at,
        },
      });
      if (updated.count === 0) return { ok: false, reason: "changed" };

      await tx.artistWorkSubmissionEvent.create({
        data: {
          submissionId: input.submissionId,
          kind: input.kind === "artwork" ? "ARTWORK_UPLOADED" : "PROOF_UPLOADED",
          actorKind: "ARTIST",
          actorId: input.creatorId,
          revision: nextRev,
          createdAt: input.at,
        },
      });

      const fresh = await tx.artistWorkSubmission.findUnique({ where: { id: input.submissionId } });
      if (!fresh) return { ok: false, reason: "not-found" };
      const replacedKey = input.kind === "artwork" ? current.artworkObjectKey : current.proofObjectKey;
      return { ok: true, value: { submission: toStored(fresh), replacedKey } };
    });
  },

  async submit(input): Promise<OptimisticWriteResult<StoredWorkSubmission>> {
    ensureDelegate();
    return prisma.$transaction(async (tx) => {
      const nextRev = input.expectedRevision + 1;
      const updated = await tx.artistWorkSubmission.updateMany({
        where: {
          id: input.submissionId,
          creatorId: input.creatorId,
          status: { in: ["DRAFT", "CHANGES_REQUESTED"] },
          revision: input.expectedRevision,
        },
        data: {
          status: "SUBMITTED",
          revision: nextRev,
          declarationVersion: input.declarationVersion,
          declarationAcceptedAt: input.at,
          submittedAt: input.at,
          reviewNote: null,
          updatedAt: input.at,
        },
      });
      if (updated.count === 0) return { ok: false, reason: "changed" };
      await tx.artistWorkSubmissionEvent.create({
        data: {
          submissionId: input.submissionId,
          kind: "SUBMITTED",
          actorKind: "ARTIST",
          actorId: input.creatorId,
          revision: nextRev,
          createdAt: input.at,
        },
      });
      const fresh = await tx.artistWorkSubmission.findUnique({ where: { id: input.submissionId } });
      return fresh ? { ok: true, value: toStored(fresh) } : { ok: false, reason: "not-found" };
    });
  },

  async withdraw(input): Promise<OptimisticWriteResult<{ submission: StoredWorkSubmission; removedKeys: string[] }>> {
    ensureDelegate();
    return prisma.$transaction(async (tx) => {
      const current = await tx.artistWorkSubmission.findFirst({
        where: {
          id: input.submissionId,
          creatorId: input.creatorId,
          status: { in: ["DRAFT", "SUBMITTED", "CHANGES_REQUESTED", "APPROVED"] },
          revision: input.expectedRevision,
        },
        select: { designId: true, artworkObjectKey: true, proofObjectKey: true },
      });
      if (!current) return { ok: false, reason: "changed" };

      const unapproved = current.designId === null;
      const removedKeys = unapproved
        ? [current.artworkObjectKey, current.proofObjectKey].filter((k): k is string => Boolean(k))
        : [];

      const nextRev = input.expectedRevision + 1;
      const updated = await tx.artistWorkSubmission.updateMany({
        where: {
          id: input.submissionId,
          creatorId: input.creatorId,
          status: { in: ["DRAFT", "SUBMITTED", "CHANGES_REQUESTED", "APPROVED"] },
          revision: input.expectedRevision,
        },
        data: {
          status: "WITHDRAWN",
          revision: nextRev,
          withdrawnAt: input.at,
          updatedAt: input.at,
          ...(unapproved
            ? {
                artworkObjectKey: null,
                artworkMimeType: null,
                artworkSha256: null,
                artworkWidth: null,
                artworkHeight: null,
                artworkBytes: null,
                proofObjectKey: null,
                proofMimeType: null,
                proofSha256: null,
                proofBytes: null,
              }
            : {}),
        },
      });
      if (updated.count === 0) return { ok: false, reason: "changed" };

      // Stop future sales immediately if a Design was already created from this submission,
      // without touching any historical Order or OrderItemSnapshot (INV-003).
      if (current.designId) {
        await tx.design.updateMany({
          where: { id: current.designId, creatorId: input.creatorId },
          data: { status: "PAUSED", visibility: "PRIVATE" },
        });
      }

      await tx.artistWorkSubmissionEvent.create({
        data: {
          submissionId: input.submissionId,
          kind: "WITHDRAWN",
          actorKind: "ARTIST",
          actorId: input.creatorId,
          revision: nextRev,
          createdAt: input.at,
        },
      });

      const fresh = await tx.artistWorkSubmission.findUnique({ where: { id: input.submissionId } });
      return fresh ? { ok: true, value: { submission: toStored(fresh), removedKeys } } : { ok: false, reason: "not-found" };
    });
  },

  async requestChanges(input): Promise<OptimisticWriteResult<StoredWorkSubmission>> {
    ensureDelegate();
    return prisma.$transaction(async (tx) => {
      const nextRev = input.expectedRevision + 1;
      const updated = await tx.artistWorkSubmission.updateMany({
        where: {
          id: input.submissionId,
          status: "SUBMITTED",
          revision: input.expectedRevision,
        },
        data: {
          status: "CHANGES_REQUESTED",
          revision: nextRev,
          reviewNote: input.note,
          decidedBy: input.adminId,
          decidedAt: input.at,
          updatedAt: input.at,
        },
      });
      if (updated.count === 0) return { ok: false, reason: "changed" };
      await tx.artistWorkSubmissionEvent.create({
        data: {
          submissionId: input.submissionId,
          kind: "CHANGES_REQUESTED",
          actorKind: "ADMIN",
          actorId: input.adminId,
          revision: nextRev,
          note: input.note,
          createdAt: input.at,
        },
      });
      const fresh = await tx.artistWorkSubmission.findUnique({ where: { id: input.submissionId } });
      return fresh ? { ok: true, value: toStored(fresh) } : { ok: false, reason: "not-found" };
    });
  },

  async decline(input): Promise<OptimisticWriteResult<{ submission: StoredWorkSubmission; removedKeys: string[] }>> {
    ensureDelegate();
    return prisma.$transaction(async (tx) => {
      const current = await tx.artistWorkSubmission.findFirst({
        where: {
          id: input.submissionId,
          status: "SUBMITTED",
          revision: input.expectedRevision,
        },
        select: { artworkObjectKey: true, proofObjectKey: true },
      });
      if (!current) return { ok: false, reason: "changed" };
      const removedKeys = [current.artworkObjectKey, current.proofObjectKey].filter((k): k is string => Boolean(k));

      const nextRev = input.expectedRevision + 1;
      const updated = await tx.artistWorkSubmission.updateMany({
        where: {
          id: input.submissionId,
          status: "SUBMITTED",
          revision: input.expectedRevision,
        },
        data: {
          status: "DECLINED",
          revision: nextRev,
          reviewNote: input.note,
          decidedBy: input.adminId,
          decidedAt: input.at,
          updatedAt: input.at,
          artworkObjectKey: null,
          artworkMimeType: null,
          artworkSha256: null,
          artworkWidth: null,
          artworkHeight: null,
          artworkBytes: null,
          proofObjectKey: null,
          proofMimeType: null,
          proofSha256: null,
          proofBytes: null,
        },
      });
      if (updated.count === 0) return { ok: false, reason: "changed" };
      await tx.artistWorkSubmissionEvent.create({
        data: {
          submissionId: input.submissionId,
          kind: "DECLINED",
          actorKind: "ADMIN",
          actorId: input.adminId,
          revision: nextRev,
          note: input.note,
          createdAt: input.at,
        },
      });
      const fresh = await tx.artistWorkSubmission.findUnique({ where: { id: input.submissionId } });
      return fresh ? { ok: true, value: { submission: toStored(fresh), removedKeys } } : { ok: false, reason: "not-found" };
    });
  },

  async markApproved(input): Promise<OptimisticWriteResult<StoredWorkSubmission>> {
    ensureDelegate();
    return prisma.$transaction(async (tx) => {
      // Re-verify active hand-made confirmation & no withdrawal inside the final commit tx (W1-H1, W1-M4).
      const current = await tx.artistWorkSubmission.findFirst({
        where: {
          id: input.submissionId,
          status: "SUBMITTED",
          revision: input.expectedRevision,
        },
        select: { creatorId: true },
      });
      if (!current) return { ok: false, reason: "changed" };

      const [detail, withdrawal] = await Promise.all([
        tx.artistDetail.findUnique({
          where: { creatorId: current.creatorId },
          select: { handMadeAgreedAt: true },
        }),
        tx.artistConfirmationWithdrawal.findUnique({
          where: { creatorId: current.creatorId },
          select: { creatorId: true },
        }),
      ]);
      if (!detail?.handMadeAgreedAt || withdrawal) {
        return { ok: false, reason: "confirmation-missing" };
      }

      const nextRev = input.expectedRevision + 1;
      const updated = await tx.artistWorkSubmission.updateMany({
        where: {
          id: input.submissionId,
          status: "SUBMITTED",
          revision: input.expectedRevision,
        },
        data: {
          status: "APPROVED",
          revision: nextRev,
          title: input.fields.title,
          titleVi: input.fields.titleVi,
          description: input.fields.description,
          descriptionVi: input.fields.descriptionVi,
          styleIds: input.fields.styleIds,
          specialtyIds: input.fields.specialtyIds,
          requestedMediaCodes: input.fields.requestedMediaCodes,
          designId: input.designId,
          reviewNote: null,
          decidedBy: input.adminId,
          decidedAt: input.at,
          updatedAt: input.at,
        },
      });
      if (updated.count === 0) return { ok: false, reason: "changed" };

      // Flip the newly created draft Design to PUBLISHED/PUBLIC ONLY after the lock succeeded (W1-H1).
      if (input.publishNow) {
        await tx.design.update({
          where: { id: input.designId },
          data: { status: "PUBLISHED", visibility: "PUBLIC", publishedAt: input.at },
        });
      }

      await tx.artistWorkSubmissionEvent.create({
        data: {
          submissionId: input.submissionId,
          kind: "APPROVED",
          actorKind: "ADMIN",
          actorId: input.adminId,
          revision: nextRev,
          createdAt: input.at,
        },
      });
      const fresh = await tx.artistWorkSubmission.findUnique({ where: { id: input.submissionId } });
      return fresh ? { ok: true, value: toStored(fresh) } : { ok: false, reason: "not-found" };
    });
  },
};

/** Admin counter: how many artist works are waiting for review, or null if migration 0026 is not applied. */
export async function countSubmittedWorks(): Promise<number | null> {
  try {
    ensureDelegate();
    return await prisma.artistWorkSubmission.count({ where: { status: "SUBMITTED" } });
  } catch {
    return null;
  }
}

/** Whether migration 0026 tables are present in this database. */
export async function workSubmissionsTablesState(): Promise<"ready" | "missing" | "error"> {
  try {
    ensureDelegate();
    await prisma.artistWorkSubmission.count();
    return "ready";
  } catch (error: unknown) {
    return isWorkSubmissionSchemaMissing(error) ? "missing" : "error";
  }
}

/** Admin queue list: SUBMITTED works first (oldest first), followed by recent decided works. */
export async function listWorkSubmissionsForAdmin(): Promise<
  { ok: true; waiting: AdminWorkQueueRow[]; recent: AdminWorkQueueRow[] } | { ok: false; missing: boolean }
> {
  try {
    ensureDelegate();
    const [waitingRows, recentRows] = await Promise.all([
      prisma.artistWorkSubmission.findMany({
        where: { status: "SUBMITTED" },
        include: {
          creator: {
            select: {
              displayName: true,
              slug: true,
              artistDetail: { select: { handMadeAgreedAt: true } },
            },
          },
        },
        orderBy: [{ submittedAt: "asc" }, { createdAt: "asc" }],
        take: 100,
      }),
      prisma.artistWorkSubmission.findMany({
        where: { status: { in: ["CHANGES_REQUESTED", "APPROVED", "DECLINED", "WITHDRAWN"] } },
        include: {
          creator: {
            select: {
              displayName: true,
              slug: true,
              artistDetail: { select: { handMadeAgreedAt: true } },
            },
          },
        },
        orderBy: [{ updatedAt: "desc" }],
        take: 40,
      }),
    ]);

    const mapRow = (row: (typeof waitingRows)[number]): AdminWorkQueueRow => ({
      submission: toStored(row),
      artistName: row.creator.displayName,
      artistSlug: row.creator.slug,
      handMadeAgreed: row.creator.artistDetail?.handMadeAgreedAt !== null && row.creator.artistDetail?.handMadeAgreedAt !== undefined,
    });

    return { ok: true, waiting: waitingRows.map(mapRow), recent: recentRows.map(mapRow) };
  } catch (error: unknown) {
    return { ok: false, missing: isWorkSubmissionSchemaMissing(error) };
  }
}

/** Helper to read one file metadata tuple from a submission row. */
export function submissionFileMeta(
  submission: StoredWorkSubmission,
  kind: WorkFileKind
): { objectKey: string; mimeType: string; sha256: string | null } | null {
  const objectKey = kind === "artwork" ? submission.artworkObjectKey : submission.proofObjectKey;
  const mimeType = kind === "artwork" ? submission.artworkMimeType : submission.proofMimeType;
  const sha256 = kind === "artwork" ? submission.artworkSha256 : submission.proofSha256;
  if (!objectKey || !mimeType) return null;
  return { objectKey, mimeType, sha256 };
}
