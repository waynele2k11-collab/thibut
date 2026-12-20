import "server-only";
/**
 * Database implementation of the custom order storage port (ports.ts).
 *
 * The delegates are typed by hand here rather than through the generated Prisma client, so the
 * exact tables and columns this file relies on are visible in one place and are pinned against
 * prisma/schema.prisma and the 0005 migration by tests/custom-orders-schema.test.ts.
 */
import crypto from "node:crypto";
import prisma from "@/lib/prisma";
import { RESIN_KEEPSAKE_PRODUCT_SLUG } from "@/lib/catalog/divisions";
import { LISTED_CATEGORY_WHERE } from "@/lib/catalog/listedDesigns";
import { sizeLabel, type DimensionsMm } from "@/lib/catalog/sizeLabel";
import { loadVariantDimensions } from "@/lib/catalog/variantDimensions";
import type {
  CreateRequestResult,
  CustomRequestStore,
  CustomSizeOption,
  NewRequestRecord,
  PendingUpload,
  PublicDesignRef,
} from "./ports";
import {
  PENDING_OBJECT_PREFIX,
  type UploadUsage,
  type UploadUsageQuery,
} from "./ports";
import { serializeQuoteLines, type StoredQuoteLine } from "./quote";
import { saveRequestSiteLocale } from "./request-locale-store";
import { DEFAULT_CUSTOM_ORDER_SETTINGS, type CustomOrderSettingsValues } from "./settings";

const SETTINGS_ROW_ID = 1;

const SETTINGS_SELECT = {
  depositsEnabled: true,
  depositPercent: true,
  freePhotoSwaps: true,
  maxPhotoSwapsPerOrder: true,
  minWidthMm: true,
  minHeightMm: true,
  maxWidthMm: true,
  maxHeightMm: true,
  maxReferences: true,
  unpaidReminderDays: true,
  unpaidCloseDays: true,
  notifyFounder: true,
  maxUploadsPerDay: true,
  maxUploadMbPerDay: true,
  maxUploadSessionsPerHour: true,
  maxUploadsPerSession: true,
  reviewHoldPerDay: true,
  emergencyStopPerDay: true,
} as const;

const PUBLIC_DESIGN_WHERE = {
  status: "PUBLISHED",
  visibility: "PUBLIC",
  catalogImageUrls: { isEmpty: false },
} as const;

const DESIGN_SELECT = { id: true, slug: true, title: true, catalogImageUrls: true } as const;

interface DesignRow {
  id: string;
  slug: string;
  title: string;
  catalogImageUrls: string[];
}

interface VariantRow {
  id: string;
  size: string | null;
}

/** The offered sizes: active variants of the in-house keepsake product, while it is on sale. */
const CUSTOM_SIZE_WHERE = {
  active: true,
  product: { slug: RESIN_KEEPSAKE_PRODUCT_SLUG, status: "ACTIVE", fulfillmentMode: "IN_HOUSE" },
} as const;

interface CountResult {
  count: number;
}

type RequestCreateArgs = Parameters<CustomOrdersDb["designRequest"]["create"]>[0];
/** Filters this file uses on the upload records. */
interface UploadWhere {
  sessionId?: string;
  purpose?: string;
  clientHash?: string;
  claimedAt?: null;
  deletedAt?: null;
  createdAt?: { gte?: Date; lt?: Date };
}
type UploadClaimArgs = {
  where: { objectKey: { in: string[] }; claimedAt: null };
  data: { claimedAt: Date };
};

/** The two tables the request and its claim are written to, inside one transaction. */
type RequestWriteTx = Pick<CustomOrdersDb, "designRequest" | "designRequestUpload">;

/**
 * Thrown inside the transaction when an uploaded image of this request is already attached to
 * something else (another request, or an artist's application): nothing of the request is kept.
 */
class FileReusedError extends Error {}

interface CustomOrdersDb {
  /** The interactive form: every statement commits, or (when the function throws) none does. */
  $transaction<T>(run: (tx: RequestWriteTx) => Promise<T>): Promise<T>;
  designRequestUpload: {
    count(args: { where: UploadWhere }): Promise<number>;
    aggregate(args: {
      where: UploadWhere;
      _sum: { sizeBytes: true };
    }): Promise<{ _sum: { sizeBytes: number | null } }>;
    create(args: {
      data: {
        id?: string;
        sessionId: string;
        objectKey: string;
        purpose: string;
        sizeBytes: number;
        clientHash?: string | null;
        createdAt: Date;
      };
      select: { id: true };
    }): Promise<{ id: string }>;
    findMany(args: {
      where: UploadWhere;
      orderBy?: Array<{ deleteTries: "asc" } | { createdAt: "asc" }>;
      take?: number;
      distinct?: ["sessionId"];
      select: { id: true; objectKey?: true; createdAt?: true; sessionId?: true };
    }): Promise<Array<{ id: string; objectKey: string; createdAt: Date; sessionId: string }>>;
    updateMany(
      args:
        | UploadClaimArgs
        | { where: { id: { in: string[] }; deletedAt: null }; data: { deletedAt: Date } }
        | { where: { id: { in: string[] } }; data: { deleteTries: { increment: number } } }
        | { where: { id: string; claimedAt: null; deletedAt: null }; data: { objectKey: string; sizeBytes: number } }
    ): PromiseLike<CountResult> & Promise<CountResult>;
    deleteMany(args: { where: { id: string; claimedAt: null } }): Promise<CountResult>;
  };
  customOrderSettings: {
    findUnique(args: {
      where: { id: number };
      select: typeof SETTINGS_SELECT;
    }): Promise<CustomOrderSettingsValues | null>;
  };
  catalogVariant: {
    findMany(args: {
      where: typeof CUSTOM_SIZE_WHERE;
      orderBy: { baseRetailMinor: "asc" };
      select: { id: true; size: true };
    }): Promise<VariantRow[]>;
    findFirst(args: {
      where: typeof CUSTOM_SIZE_WHERE & { id: string };
      select: { id: true; size: true };
    }): Promise<VariantRow | null>;
  };
  design: {
    findMany(args: {
      where: typeof PUBLIC_DESIGN_WHERE & { slug?: { in: string[] } } & Partial<typeof LISTED_CATEGORY_WHERE>;
      select: typeof DESIGN_SELECT;
      orderBy?: Array<{ publishedAt: "desc" } | { createdAt: "desc" }>;
      take?: number;
    }): Promise<DesignRow[]>;
  };
  designRequest: {
    count(args: {
      where: { email?: string; clientHash?: string; createdAt: { gte: Date } };
    }): Promise<number>;
    create(args: {
      data: {
        requestNumber: string;
        tier: string;
        status: string;
        customerName: string;
        email: string;
        phone: string | null;
        division: string;
        occasion: string | null;
        catalogVariantId: string | null;
        customWidthMm: number | null;
        customHeightMm: number | null;
        sides: string;
        names: string | null;
        eventDate: string | null;
        verseId: string | null;
        verseText: string | null;
        language: string;
        notes: string | null;
        consentRightsAt: Date;
        consentPhotoAt: Date;
        consentTermsAt: Date;
        linkTokenHash: string;
        clientHash: string | null;
        heldAt: Date | null;
        templateId?: string | null;
        depositPercentAtSubmit?: number | null;
        freePhotoSwapsAtSubmit?: number | null;
        maxPhotoSwapsAtSubmit?: number | null;
        quotes?: {
          create: Array<{
            version: number;
            linesJson: StoredQuoteLine[];
            totalMinor: bigint;
            status: string;
            sentAt: Date;
          }>;
        };
        files: {
          create: Array<{
            id: string;
            purpose: string;
            objectKey: string;
            mimeType: string;
            sha256: string;
            width: number;
            height: number;
            sizeBytes: number;
          }>;
        };
        references: {
          create: Array<{
            kind: string;
            designId: string | null;
            fileId: string | null;
            position: number;
          }>;
        };
        events: {
          create: Array<{ actor: string; type: string; detail: Record<string, unknown> }>;
        };
      };
      select: { id: true };
    }): PromiseLike<{ id: string }> & Promise<{ id: string }>;
  };
}

function db(): CustomOrdersDb {
  return prisma as unknown as CustomOrdersDb;
}

/** "Small · 4 × 4 in (10 × 10 cm)"; just the name while the size has no stored dimensions. */
function toSizeOption(row: VariantRow, dimensions: Map<string, DimensionsMm>): CustomSizeOption {
  return { variantId: row.id, label: sizeLabel(row.size ?? "One size", dimensions.get(row.id)) };
}

function toDesignRef(row: DesignRow): PublicDesignRef {
  return { id: row.id, slug: row.slug, title: row.title, imageUrl: row.catalogImageUrls[0] };
}

/** Prisma's code for a unique constraint violation. */
function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}

export const prismaCustomRequestStore: CustomRequestStore = {
  async getSettings() {
    const row = await db().customOrderSettings.findUnique({
      where: { id: SETTINGS_ROW_ID },
      select: SETTINGS_SELECT,
    });
    return row ?? DEFAULT_CUSTOM_ORDER_SETTINGS;
  },

  async listCustomSizeOptions() {
    const rows = await db().catalogVariant.findMany({
      where: CUSTOM_SIZE_WHERE,
      orderBy: { baseRetailMinor: "asc" },
      select: { id: true, size: true },
    });
    const dimensions = await loadVariantDimensions(rows.map((row) => row.id));
    return rows.map((row) => toSizeOption(row, dimensions));
  },

  async findCustomSizeOption(variantId) {
    const row = await db().catalogVariant.findFirst({
      where: { ...CUSTOM_SIZE_WHERE, id: variantId },
      select: { id: true, size: true },
    });
    return row ? toSizeOption(row, await loadVariantDimensions([row.id])) : null;
  },

  async findPublicDesignsBySlugs(slugs) {
    if (slugs.length === 0) return [];
    const rows = await db().design.findMany({
      where: { ...PUBLIC_DESIGN_WHERE, slug: { in: [...slugs] } },
      select: DESIGN_SELECT,
    });
    const bySlug = new Map(rows.map((row) => [row.slug, row]));
    const ordered: PublicDesignRef[] = [];
    for (const slug of slugs) {
      const row = bySlug.get(slug);
      if (row) ordered.push(toDesignRef(row));
    }
    return ordered;
  },

  async listReferenceDesigns(limit) {
    const rows = await db().design.findMany({
      // The picker is a listing: designs in a hidden category or collection are left out.
      where: { ...PUBLIC_DESIGN_WHERE, ...LISTED_CATEGORY_WHERE },
      select: DESIGN_SELECT,
      orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
      take: limit,
    });
    return rows.map(toDesignRef);
  },

  async countRecentRequestsForEmail(email, since) {
    return db().designRequest.count({ where: { email, createdAt: { gte: since } } });
  },

  async countRequestsSince(since) {
    return db().designRequest.count({ where: { createdAt: { gte: since } } });
  },

  async countRequestsForClientSince(clientHash, since) {
    return db().designRequest.count({ where: { clientHash, createdAt: { gte: since } } });
  },

  // Its own write, outside the transaction below, and it never throws (migration 0012).
  async saveSiteLocale(requestId, locale) {
    await saveRequestSiteLocale(requestId, locale);
  },

  async createRequest(record: NewRequestRecord): Promise<CreateRequestResult> {
    const args: RequestCreateArgs = {
        data: {
          requestNumber: record.requestNumber,
          tier: record.tier,
          status: record.status,
          customerName: record.customerName,
          email: record.email,
          phone: record.phone,
          division: record.division,
          occasion: record.occasion,
          catalogVariantId: record.catalogVariantId,
          customWidthMm: record.customWidthMm,
          customHeightMm: record.customHeightMm,
          sides: record.sides,
          names: record.names,
          eventDate: record.eventDate,
          verseId: record.verseId,
          verseText: record.verseText,
          language: record.language,
          notes: record.notes,
          consentRightsAt: record.consentAt,
          consentPhotoAt: record.consentAt,
          consentTermsAt: record.consentAt,
          linkTokenHash: record.linkTokenHash,
          clientHash: record.clientHash,
          heldAt: record.heldAt,
          ...(record.templateId ? { templateId: record.templateId } : {}),
          // The terms in force now: later changes to the settings leave this request alone.
          ...(record.terms ?? {}),
          // A Personalized request carries its fixed price from the first moment.
          ...(record.fixedPrice
            ? {
                quotes: {
                  create: [
                    {
                      version: 1,
                      linesJson: serializeQuoteLines(record.fixedPrice.lines),
                      totalMinor: record.fixedPrice.totalMinor,
                      status: "SENT",
                      sentAt: record.createdAt,
                    },
                  ],
                },
              }
            : {}),
          files: {
            create: record.files.map((file) => ({
              id: file.id,
              purpose: file.purpose,
              objectKey: file.objectKey,
              mimeType: file.mimeType,
              sha256: file.sha256,
              width: file.width,
              height: file.height,
              sizeBytes: file.sizeBytes,
            })),
          },
          references: {
            create: record.references.map((reference) => ({
              kind: reference.kind,
              designId: reference.designId,
              fileId: reference.fileId,
              position: reference.position,
            })),
          },
          events: {
            create: [
              { actor: record.event.actor, type: record.event.type, detail: record.event.detail },
            ],
          },
        },
        select: { id: true },
    };
    try {
      if (record.files.length === 0) {
        const created = await db().designRequest.create(args);
        return { ok: true, id: created.id };
      }
      // The request and the "claimed" mark on its uploads commit together, or not at all.
      // Every image must be claimed by this very write: one that is already claimed belongs
      // to something else (a request, or an artist's application, which keeps its files in a
      // table of its own and so is not caught by this table's unique index). Then nothing of
      // this request is stored (review of stage A1, L1).
      const created = await db().$transaction(async (tx) => {
        const row = await tx.designRequest.create(args);
        const claimed = await tx.designRequestUpload.updateMany({
          where: { objectKey: { in: record.files.map((file) => file.objectKey) }, claimedAt: null },
          data: { claimedAt: record.createdAt },
        });
        if (claimed.count !== record.files.length) throw new FileReusedError();
        return row;
      });
      return { ok: true, id: created.id };
    } catch (error: unknown) {
      if (error instanceof FileReusedError) return { ok: false, reason: "file-reused" };
      if (isUniqueViolation(error)) {
        // Prisma names the columns (or the index) of the constraint that refused the row.
        const target = JSON.stringify((error as { meta?: { target?: unknown } }).meta?.target ?? "");
        return { ok: false, reason: target.includes("objectKey") ? "file-reused" : "duplicate" };
      }
      throw error;
    }
  },

  async reserveUpload(upload: PendingUpload) {
    const id = crypto.randomUUID();
    await db().designRequestUpload.create({
      data: {
        id,
        sessionId: upload.sessionId,
        // No file is stored yet. The placeholder is unique, as the column requires.
        objectKey: `${PENDING_OBJECT_PREFIX}${id}`,
        purpose: upload.purpose,
        sizeBytes: upload.sizeBytes,
        clientHash: upload.clientHash,
        createdAt: upload.createdAt,
      },
      select: { id: true },
    });
    return id;
  },

  async uploadUsage(query: UploadUsageQuery): Promise<UploadUsage> {
    const day = { createdAt: { gte: query.daySince } };
    const [dayCount, daySum, sessionCount, sessionPurposeCount, sessions] = await Promise.all([
      db().designRequestUpload.count({ where: day }),
      db().designRequestUpload.aggregate({ where: day, _sum: { sizeBytes: true } }),
      db().designRequestUpload.count({ where: { sessionId: query.sessionId } }),
      db().designRequestUpload.count({ where: { sessionId: query.sessionId, purpose: query.purpose } }),
      query.clientHash
        ? db().designRequestUpload.findMany({
            where: { clientHash: query.clientHash, createdAt: { gte: query.hourSince } },
            distinct: ["sessionId"],
            select: { id: true, sessionId: true },
            take: 200,
          })
        : Promise.resolve([]),
    ]);
    return {
      dayCount,
      dayBytes: daySum._sum.sizeBytes ?? 0,
      sessionCount,
      sessionPurposeCount,
      addressSessions: sessions.length,
    };
  },

  async completeUpload(id, stored) {
    const updated = await db().designRequestUpload.updateMany({
      where: { id, claimedAt: null, deletedAt: null },
      data: { objectKey: stored.objectKey, sizeBytes: stored.sizeBytes },
    });
    return updated.count === 1;
  },

  async discardUpload(id) {
    await db().designRequestUpload.deleteMany({ where: { id, claimedAt: null } });
  },

  async trackOrphan(objectKey) {
    await db().designRequestUpload.create({
      data: {
        sessionId: "orphan",
        objectKey,
        purpose: "ORPHAN",
        sizeBytes: 0,
        // Dated at the epoch: due for clean-up at once, and outside every cap's window.
        createdAt: new Date(0),
      },
      select: { id: true },
    });
  },

  async uploadTotalsSince(since) {
    const where = { createdAt: { gte: since } };
    const [count, sum] = await Promise.all([
      db().designRequestUpload.count({ where }),
      db().designRequestUpload.aggregate({ where, _sum: { sizeBytes: true } }),
    ]);
    return { count, bytes: sum._sum.sizeBytes ?? 0 };
  },

  async listUnclaimedUploads(before, limit) {
    return db().designRequestUpload.findMany({
      where: { claimedAt: null, deletedAt: null, createdAt: { lt: before } },
      // Fewest failed deletes first, so one stubborn file cannot hold up the rest.
      orderBy: [{ deleteTries: "asc" }, { createdAt: "asc" }],
      take: limit,
      select: { id: true, objectKey: true, createdAt: true },
    });
  },

  async countUnclaimedUploads(before) {
    return db().designRequestUpload.count({
      where: { claimedAt: null, deletedAt: null, createdAt: { lt: before } },
    });
  },

  async noteUploadDeleteFailed(ids) {
    if (ids.length === 0) return;
    await db().designRequestUpload.updateMany({
      where: { id: { in: [...ids] } },
      data: { deleteTries: { increment: 1 } },
    });
  },

  async markUploadsDeleted(ids, at) {
    if (ids.length === 0) return 0;
    const result = await db().designRequestUpload.updateMany({
      where: { id: { in: [...ids] }, deletedAt: null },
      data: { deletedAt: at },
    });
    return result.count;
  },
};
