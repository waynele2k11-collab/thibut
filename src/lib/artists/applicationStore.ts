import "server-only";
import prisma from "@/lib/prisma";
import { ART_LISTS_MIGRATION_TEXT, ArtListsMissingError, isArtListsMissing } from "./artLists";
import { isApplicationStatus, type ApplicationStatus } from "./application";
import type { ApplicationStorePort, NewApplication } from "./applicationSubmit";

/**
 * Artist applications and their private sample pictures (migration 0023). The tables are
 * named by hand, so this file type-checks against a database client generated before they
 * existed; tests/artist-applications.test.ts checks the names against prisma/schema.prisma.
 *
 * Nothing here is read by a public page. The public form only writes (createApplication) and
 * counts (the caps); every read below is for Admin, Artists, Applications, whose pages,
 * actions and route check the administrator's session first.
 */

interface ApplicationRow {
  id: string;
  status: string;
  name: string;
  email: string;
  city: string | null;
  country: string | null;
  bio: string | null;
  websiteUrl: string | null;
  links: unknown;
  styleIds: string[];
  specialtyIds: string[];
  locale: string;
  consentVersion: string;
  consentSentences: unknown;
  consentAt: Date;
  declineNote: string | null;
  decidedAt: Date | null;
  approvedCreatorId: string | null;
  createdAt: Date;
}

interface ImageRow {
  id: string;
  applicationId: string;
  objectKey: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  position: number;
  deletedAt: Date | null;
}

interface ApplicationsDb {
  artistApplication?: {
    count(args: { where: Record<string, unknown> }): Promise<number>;
    create(args: { data: Record<string, unknown> }): Promise<unknown>;
    findMany(args: { where?: Record<string, unknown>; orderBy?: unknown; select?: Record<string, unknown>; take?: number }): Promise<unknown[]>;
    findUnique(args: { where: { id: string }; select?: Record<string, unknown> }): Promise<unknown>;
    updateMany(args: { where: Record<string, unknown>; data: Record<string, unknown> }): Promise<{ count: number }>;
  };
  artistApplicationImage?: {
    createMany(args: { data: Array<Record<string, unknown>> }): Promise<unknown>;
    findMany(args: { where: Record<string, unknown>; orderBy?: unknown; select?: Record<string, unknown> }): Promise<unknown[]>;
    findFirst(args: { where: Record<string, unknown>; select?: Record<string, unknown> }): Promise<unknown>;
    updateMany(args: { where: Record<string, unknown>; data: Record<string, unknown> }): Promise<{ count: number }>;
  };
  designRequestUpload: {
    updateMany(args: { where: Record<string, unknown>; data: Record<string, unknown> }): Promise<{ count: number }>;
  };
}

function applications(client: unknown = prisma): NonNullable<ApplicationsDb["artistApplication"]> {
  const found = (client as ApplicationsDb).artistApplication;
  // A client generated before the model existed: the same as "the table is not there".
  if (!found) throw new ArtListsMissingError("artistApplication");
  return found;
}

function images(client: unknown = prisma): NonNullable<ApplicationsDb["artistApplicationImage"]> {
  const found = (client as ApplicationsDb).artistApplicationImage;
  if (!found) throw new ArtListsMissingError("artistApplicationImage");
  return found;
}

/** Thrown inside the transaction so that nothing of a refused application is kept. */
class FileReusedError extends Error {}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

/** The public form's store: the caps' counts, and the one write. */
export const prismaApplicationStore: ApplicationStorePort = {
  async countSince(since) {
    // The day's total leaves out what the administrator marked as spam: junk that was dealt
    // with does not keep real applicants out. The per-address and per-email counts below
    // still include it, so the sender gains nothing.
    return applications().count({ where: { createdAt: { gte: since }, status: { not: "SPAM" } } });
  },
  async countForClientSince(clientHash, since) {
    return applications().count({ where: { clientHash, createdAt: { gte: since } } });
  },
  async countForEmailSince(email, since) {
    return applications().count({ where: { email, createdAt: { gte: since } } });
  },
  async create(record: NewApplication) {
    try {
      await prisma.$transaction(async (tx) => {
        await applications(tx).create({
          data: {
            id: record.id,
            status: "NEW",
            name: record.name,
            email: record.email,
            city: record.city,
            country: record.country,
            bio: record.bio,
            websiteUrl: record.websiteUrl,
            links: record.links,
            styleIds: record.styleIds,
            specialtyIds: record.specialtyIds,
            locale: record.locale,
            consentVersion: record.consentVersion,
            consentSentences: record.consentSentences,
            consentAt: record.consentAt,
            clientHash: record.clientHash,
            createdAt: record.createdAt,
          },
        });
        if (record.images.length === 0) return;
        // Each picture was uploaded through the custom request form's upload service, which
        // wrote down every stored file. Claiming them here keeps its clean-up of abandoned
        // uploads away from them; a picture that is already claimed belongs to something
        // else, and then nothing of this application is stored.
        const claimed = await (tx as unknown as ApplicationsDb).designRequestUpload.updateMany({
          where: { objectKey: { in: record.images.map((image) => image.objectKey) }, claimedAt: null },
          data: { claimedAt: record.createdAt },
        });
        if (claimed.count !== record.images.length) throw new FileReusedError();
        await images(tx).createMany({
          data: record.images.map((image) => ({
            id: image.id,
            applicationId: record.id,
            objectKey: image.objectKey,
            mimeType: image.mimeType,
            sha256: image.sha256,
            width: image.width,
            height: image.height,
            sizeBytes: image.sizeBytes,
            position: image.position,
            createdAt: record.createdAt,
          })),
        });
      });
      return { ok: true };
    } catch (error: unknown) {
      if (error instanceof FileReusedError || isUniqueViolation(error)) return { ok: false, reason: "file-reused" };
      throw error;
    }
  },
};

// ---------------------------------------------------------------- admin

export interface AdminApplicationSummary {
  id: string;
  status: ApplicationStatus;
  name: string;
  email: string;
  locale: "en" | "vi";
  createdAt: Date;
  decidedAt: Date | null;
}

export interface AdminApplicationImage {
  id: string;
  width: number;
  height: number;
  sizeBytes: number;
  deleted: boolean;
}

export interface AdminApplication extends AdminApplicationSummary {
  city: string | null;
  country: string | null;
  bio: string | null;
  websiteUrl: string | null;
  links: string[];
  styleIds: string[];
  specialtyIds: string[];
  consentVersion: string;
  consentSentences: string[];
  consentAt: Date;
  declineNote: string | null;
  approvedCreatorId: string | null;
  images: AdminApplicationImage[];
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function toSummary(row: ApplicationRow): AdminApplicationSummary {
  return {
    id: row.id,
    status: isApplicationStatus(row.status) ? row.status : "NEW",
    name: row.name,
    email: row.email,
    locale: row.locale === "vi" ? "vi" : "en",
    createdAt: row.createdAt,
    decidedAt: row.decidedAt,
  };
}

export type AdminApplicationsRead =
  | { ok: true; applications: AdminApplicationSummary[] }
  | { ok: false; missing: boolean; message: string };

export const APPLICATIONS_LIST_LIMIT = 200;

/** Admin's read of the applications, new ones first, then the newest. Says when it failed. */
export async function loadApplicationsForAdmin(): Promise<AdminApplicationsRead> {
  try {
    const rows = (await applications().findMany({
      orderBy: [{ createdAt: "desc" }],
      take: APPLICATIONS_LIST_LIMIT,
    })) as ApplicationRow[];
    const list = rows.map(toSummary);
    return {
      ok: true,
      applications: [...list.filter((one) => one.status === "NEW"), ...list.filter((one) => one.status !== "NEW")],
    };
  } catch (error: unknown) {
    const missing = isArtListsMissing(error);
    return {
      ok: false,
      missing,
      message: missing ? ART_LISTS_MIGRATION_TEXT : "The applications could not be read just now. Reload this page.",
    };
  }
}

/** How many applications wait to be looked at, or null when that cannot be read. Never throws. */
export async function countNewApplications(): Promise<number | null> {
  try {
    return await applications().count({ where: { status: "NEW" } });
  } catch {
    return null;
  }
}

/** One application with its pictures, or null when there is none. Throws when unreadable. */
export async function loadApplicationForAdmin(id: string): Promise<AdminApplication | null> {
  const row = (await applications().findUnique({ where: { id } })) as ApplicationRow | null;
  if (!row) return null;
  const pictures = (await images().findMany({
    where: { applicationId: id },
    orderBy: [{ position: "asc" }],
    select: { id: true, width: true, height: true, sizeBytes: true, deletedAt: true },
  })) as Array<Pick<ImageRow, "id" | "width" | "height" | "sizeBytes" | "deletedAt">>;
  return {
    ...toSummary(row),
    city: row.city,
    country: row.country,
    bio: row.bio,
    websiteUrl: row.websiteUrl,
    links: strings(row.links),
    styleIds: strings(row.styleIds),
    specialtyIds: strings(row.specialtyIds),
    consentVersion: row.consentVersion,
    consentSentences: strings(row.consentSentences),
    consentAt: row.consentAt,
    declineNote: row.declineNote,
    approvedCreatorId: row.approvedCreatorId,
    images: pictures.map((picture) => ({
      id: picture.id,
      width: picture.width,
      height: picture.height,
      sizeBytes: picture.sizeBytes,
      deleted: picture.deletedAt !== null,
    })),
  };
}

/**
 * Moves an application out of NEW, once: true only for the call that did it, so two presses
 * (or two tabs) cannot both decide the same application.
 */
export async function decideApplication(
  id: string,
  status: Exclude<ApplicationStatus, "NEW">,
  now: Date,
  declineNote: string | null = null
): Promise<boolean> {
  const changed = await applications().updateMany({
    where: { id, status: "NEW" },
    data: { status, decidedAt: now, declineNote, updatedAt: now },
  });
  return changed.count === 1;
}

/** Puts an application back to NEW when the step after the decision failed. */
export async function reopenApplication(id: string, from: Exclude<ApplicationStatus, "NEW">): Promise<void> {
  await applications().updateMany({ where: { id, status: from }, data: { status: "NEW", decidedAt: null, updatedAt: new Date() } });
}

/**
 * Writes down which artist an approved application became. True when it was written: only
 * an approved application that names no artist yet takes one, so it is written once.
 */
export async function recordApprovedArtist(id: string, creatorId: string): Promise<boolean> {
  const changed = await applications().updateMany({
    where: { id, status: "APPROVED", approvedCreatorId: null },
    data: { approvedCreatorId: creatorId, updatedAt: new Date() },
  });
  return changed.count === 1;
}

/**
 * Decided applications (approved, declined or spam) whose decision is older than `before`
 * and which still have a stored sample picture: the oldest first.
 */
export async function listApplicationsWithExpiredImages(before: Date, limit: number): Promise<string[]> {
  const rows = (await applications().findMany({
    where: {
      status: { in: ["APPROVED", "DECLINED", "SPAM"] },
      decidedAt: { lt: before },
      images: { some: { deletedAt: null } },
    },
    orderBy: [{ decidedAt: "asc" }],
    select: { id: true },
    take: limit,
  })) as Array<{ id: string }>;
  return rows.map((row) => row.id);
}

/** How many such applications there are. */
export async function countApplicationsWithExpiredImages(before: Date): Promise<number> {
  return applications().count({
    where: {
      status: { in: ["APPROVED", "DECLINED", "SPAM"] },
      decidedAt: { lt: before },
      images: { some: { deletedAt: null } },
    },
  });
}

/** Where one picture of one application is stored, for the admin route. Null when gone or unknown. */
export async function loadApplicationImageFile(
  applicationId: string,
  imageId: string
): Promise<{ objectKey: string; mimeType: string } | null> {
  const row = (await images().findFirst({
    where: { id: imageId, applicationId, deletedAt: null },
    select: { objectKey: true, mimeType: true },
  })) as Pick<ImageRow, "objectKey" | "mimeType"> | null;
  return row ? { objectKey: row.objectKey, mimeType: row.mimeType } : null;
}

/** The stored pictures of an application that have not been deleted. */
export async function loadApplicationImageKeys(applicationId: string): Promise<Array<{ id: string; objectKey: string }>> {
  return (await images().findMany({
    where: { applicationId, deletedAt: null },
    select: { id: true, objectKey: true },
  })) as Array<{ id: string; objectKey: string }>;
}

/** Marks pictures as deleted (their files are gone). */
export async function markApplicationImagesDeleted(imageIds: readonly string[], now: Date): Promise<void> {
  if (imageIds.length === 0) return;
  await images().updateMany({ where: { id: { in: [...imageIds] } }, data: { deletedAt: now } });
}
