import "server-only";
/**
 * Database implementation of the custom order storage port (ports.ts).
 *
 * The delegates are typed by hand here rather than through the generated Prisma client, so the
 * exact tables and columns this file relies on are visible in one place and are pinned against
 * prisma/schema.prisma and the 0005 migration by tests/custom-orders-schema.test.ts.
 */
import prisma from "@/lib/prisma";
import { RESIN_KEEPSAKE_PRODUCT_SLUG } from "@/lib/catalog/divisions";
import type {
  CreateRequestResult,
  CustomRequestStore,
  CustomSizeOption,
  NewRequestRecord,
  PendingUpload,
  PublicDesignRef,
  UnclaimedUpload,
} from "./ports";
import { DEFAULT_CUSTOM_ORDER_SETTINGS, type CustomOrderSettingsValues } from "./settings";
import { OPEN_REQUEST_STATUSES } from "./status";

const SETTINGS_ROW_ID = 1;

const SETTINGS_SELECT = {
  depositsEnabled: true,
  depositPercent: true,
  freePhotoSwaps: true,
  minWidthMm: true,
  minHeightMm: true,
  maxWidthMm: true,
  maxHeightMm: true,
  maxReferences: true,
  unpaidReminderDays: true,
  unpaidCloseDays: true,
  notifyFounder: true,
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
type UploadClaimArgs = {
  where: { objectKey: { in: string[] }; claimedAt: null };
  data: { claimedAt: Date };
};

interface CustomOrdersDb {
  /** The array form: every statement commits, or none does. */
  $transaction<A, B>(operations: [PromiseLike<A>, PromiseLike<B>]): Promise<[A, B]>;
  designRequestUpload: {
    count(args: { where: { sessionId: string } }): Promise<number>;
    create(args: {
      data: {
        sessionId: string;
        objectKey: string;
        purpose: string;
        sizeBytes: number;
        createdAt: Date;
      };
      select: { id: true };
    }): Promise<{ id: string }>;
    findMany(args: {
      where: { claimedAt: null; deletedAt: null; createdAt: { lt: Date } };
      orderBy: { createdAt: "asc" };
      take: number;
      select: { id: true; objectKey: true; createdAt: true };
    }): Promise<UnclaimedUpload[]>;
    updateMany(
      args: UploadClaimArgs | { where: { id: { in: string[] }; deletedAt: null }; data: { deletedAt: Date } }
    ): PromiseLike<CountResult> & Promise<CountResult>;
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
      where: typeof PUBLIC_DESIGN_WHERE & { slug?: { in: string[] } };
      select: typeof DESIGN_SELECT;
      orderBy?: Array<{ publishedAt: "desc" } | { createdAt: "desc" }>;
      take?: number;
    }): Promise<DesignRow[]>;
  };
  designRequest: {
    count(args: {
      where: { email: string; status: { in: string[] } };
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

function toSizeOption(row: VariantRow): CustomSizeOption {
  return { variantId: row.id, label: row.size ?? "One size" };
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
    return rows.map(toSizeOption);
  },

  async findCustomSizeOption(variantId) {
    const row = await db().catalogVariant.findFirst({
      where: { ...CUSTOM_SIZE_WHERE, id: variantId },
      select: { id: true, size: true },
    });
    return row ? toSizeOption(row) : null;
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
      where: PUBLIC_DESIGN_WHERE,
      select: DESIGN_SELECT,
      orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
      take: limit,
    });
    return rows.map(toDesignRef);
  },

  async countOpenRequestsForEmail(email) {
    return db().designRequest.count({
      where: { email, status: { in: [...OPEN_REQUEST_STATUSES] } },
    });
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
      const [created] = await db().$transaction([
        db().designRequest.create(args),
        db().designRequestUpload.updateMany({
          where: { objectKey: { in: record.files.map((file) => file.objectKey) }, claimedAt: null },
          data: { claimedAt: record.createdAt },
        }),
      ]);
      return { ok: true, id: created.id };
    } catch (error: unknown) {
      if (isUniqueViolation(error)) {
        // Prisma names the columns (or the index) of the constraint that refused the row.
        const target = JSON.stringify((error as { meta?: { target?: unknown } }).meta?.target ?? "");
        return { ok: false, reason: target.includes("objectKey") ? "file-reused" : "duplicate" };
      }
      throw error;
    }
  },

  async countSessionUploads(sessionId) {
    return db().designRequestUpload.count({ where: { sessionId } });
  },

  async recordPendingUpload(upload: PendingUpload) {
    await db().designRequestUpload.create({
      data: {
        sessionId: upload.sessionId,
        objectKey: upload.objectKey,
        purpose: upload.purpose,
        sizeBytes: upload.sizeBytes,
        createdAt: upload.createdAt,
      },
      select: { id: true },
    });
  },

  async listUnclaimedUploads(before, limit) {
    return db().designRequestUpload.findMany({
      where: { claimedAt: null, deletedAt: null, createdAt: { lt: before } },
      orderBy: { createdAt: "asc" },
      take: limit,
      select: { id: true, objectKey: true, createdAt: true },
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
