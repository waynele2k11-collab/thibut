import "server-only";
/**
 * Database implementation of the workflow storage port (workflow-ports.ts).
 *
 * The generated Prisma client is not relied on for types here. Each table's columns that this
 * file reads or writes are listed once in a `…Cols` interface; the compiler holds every
 * `select` and `data` object to those names, and tests/custom-orders-workflow-schema.test.ts
 * holds the interfaces to prisma/schema.prisma and the 0005 migration.
 */
import prisma from "@/lib/prisma";
import { CUSTOM_KEEPSAKE_PRODUCT_SLUG } from "@/lib/catalog/divisions";
import { parseStoredQuoteLines, serializeQuoteLines, type StoredQuoteLine } from "./quote";
import { DEFAULT_CUSTOM_ORDER_SETTINGS, type CustomOrderSettingsValues } from "./settings";
import type { DesignRequestStatus, RequestTier } from "./status";
import type {
  AwaitingDepositRow,
  ClosedRequestFiles,
  CustomOrderWorkflowStore,
  EventRow,
  NewEvent,
  ProofRow,
  ProofSide,
  QuoteRow,
  QuoteStatus,
  RequestDetail,
  RequestSummary,
  StatusMove,
} from "./workflow-ports";

// ── The columns this file uses, table by table ──────────────────────────────

interface DesignRequestCols {
  id: string;
  requestNumber: string;
  tier: string;
  status: string;
  customerName: string | null;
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
  verseText: string | null;
  language: string;
  notes: string | null;
  linkTokenHash: string;
  linkExpiresAt: Date | null;
  acceptedQuoteId: string | null;
  approvedProofId: string | null;
  approvedAt: Date | null;
  approvedByEmail: string | null;
  internalNotes: string | null;
  closeReason: string | null;
  reminderSentAt: Date | null;
  createdAt: Date;
  closedAt: Date | null;
}

interface DesignRequestFileCols {
  id: string;
  requestId: string;
  purpose: string;
  objectKey: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  deletedAt: Date | null;
  createdAt: Date;
}

interface DesignRequestReferenceCols {
  requestId: string;
  kind: string;
  designId: string | null;
  fileId: string | null;
  position: number;
}

interface DesignRequestQuoteCols {
  id: string;
  requestId: string;
  version: number;
  linesJson: StoredQuoteLine[];
  totalMinor: bigint;
  status: string;
  sentAt: Date | null;
  acceptedAt: Date | null;
}

interface DesignRequestPaymentCols {
  requestId: string;
  amountMinor: bigint;
  status: string;
}

interface DesignRequestChangeCols {
  id: string;
  requestId: string;
  proofId: string;
  comment: string;
  status: string;
  createdAt: Date;
}

interface DesignProofCols {
  id: string;
  requestId: string;
  version: number;
  side: string;
  objectKey: string;
  mimeType: string;
  sha256: string;
  sentAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
}

interface DesignRequestEventCols {
  id: string;
  requestId: string | null;
  actor: string;
  type: string;
  detail: Record<string, unknown> | null;
  createdAt: Date;
}

interface DesignRequestUploadCols {
  id: string;
  objectKey: string;
  createdAt: Date;
  claimedAt: Date | null;
  deletedAt: Date | null;
}

interface CustomOrderSettingsCols extends CustomOrderSettingsValues {
  id: number;
}

/** Existing catalog tables: read only. */
interface CatalogVariantCols {
  id: string;
  size: string | null;
  baseRetailMinor: bigint;
  productId: string;
}
interface CatalogProductCols {
  id: string;
  slug: string;
  doubleSidedMultiplierBps: number | null;
}
interface DesignCols {
  id: string;
  slug: string;
  title: string;
}

type Select<C> = { [K in keyof C]?: true };
type Where = Record<string, unknown>;
type Order = Record<string, "asc" | "desc"> | Array<Record<string, "asc" | "desc">>;

interface Table<C> {
  findMany<S extends Select<C>>(args: {
    where?: Where;
    select: S;
    orderBy?: Order;
    take?: number;
    skip?: number;
  }): Promise<Array<Pick<C, Extract<keyof S, keyof C>>>>;
  findFirst<S extends Select<C>>(args: {
    where: Where;
    select: S;
    orderBy?: Order;
  }): Promise<Pick<C, Extract<keyof S, keyof C>> | null>;
  count(args: { where?: Where }): Promise<number>;
  create(args: { data: Partial<C>; select: { id: true } }): Promise<{ id: string }>;
  updateMany(args: { where: Where; data: Partial<C> }): Promise<{ count: number }>;
  deleteMany(args: { where: Where }): Promise<{ count: number }>;
  upsert(args: { where: Where; update: Partial<C>; create: Partial<C> }): Promise<unknown>;
}

interface Tables {
  designRequest: Table<DesignRequestCols>;
  designRequestFile: Table<DesignRequestFileCols>;
  designRequestReference: Table<DesignRequestReferenceCols>;
  designRequestQuote: Table<DesignRequestQuoteCols>;
  designRequestPayment: Table<DesignRequestPaymentCols>;
  designRequestChange: Table<DesignRequestChangeCols>;
  designProof: Table<DesignProofCols>;
  designRequestEvent: Table<DesignRequestEventCols>;
  designRequestUpload: Table<DesignRequestUploadCols>;
  customOrderSettings: Table<CustomOrderSettingsCols>;
  catalogVariant: Table<CatalogVariantCols>;
  catalogProduct: Table<CatalogProductCols>;
  design: Table<DesignCols>;
}

interface Db extends Tables {
  /** Every statement inside commits, or none does. Throwing rolls everything back. */
  $transaction<T>(work: (tx: Tables) => Promise<T>): Promise<T>;
}

function db(): Db {
  return prisma as unknown as Db;
}

/** Thrown inside a transaction to undo it when a conditional write did not match. */
class Lost extends Error {}

async function attempt(work: (tx: Tables) => Promise<void>): Promise<boolean> {
  try {
    await db().$transaction(work);
    return true;
  } catch (error: unknown) {
    if (error instanceof Lost) return false;
    throw error;
  }
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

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

const SUMMARY_SELECT = {
  id: true,
  requestNumber: true,
  tier: true,
  status: true,
  customerName: true,
  email: true,
  catalogVariantId: true,
  customWidthMm: true,
  customHeightMm: true,
  createdAt: true,
} as const;

const DETAIL_SELECT = {
  ...SUMMARY_SELECT,
  phone: true,
  division: true,
  occasion: true,
  sides: true,
  names: true,
  eventDate: true,
  verseText: true,
  language: true,
  notes: true,
  internalNotes: true,
  closeReason: true,
  linkTokenHash: true,
  linkExpiresAt: true,
  acceptedQuoteId: true,
  approvedProofId: true,
  approvedAt: true,
  reminderSentAt: true,
  closedAt: true,
} as const;

function eventData(requestId: string | null, event: NewEvent, at?: Date): Partial<DesignRequestEventCols> {
  return {
    requestId,
    actor: event.actor,
    type: event.type,
    detail: event.detail ?? null,
    ...(at ? { createdAt: at } : {}),
  };
}

async function sizeLabels(ids: Array<string | null>): Promise<Map<string, CatalogVariantCols>> {
  const wanted = [...new Set(ids.filter((id): id is string => typeof id === "string"))];
  if (wanted.length === 0) return new Map();
  const rows = await db().catalogVariant.findMany({
    where: { id: { in: wanted } },
    select: { id: true, size: true, baseRetailMinor: true, productId: true },
  });
  return new Map(rows.map((row) => [row.id, row]));
}

async function loadDetail(where: Where): Promise<RequestDetail | null> {
  const row = await db().designRequest.findFirst({ where, select: DETAIL_SELECT });
  if (!row) return null;
  const requestId = row.id;
  const [files, references, quotes, proofs, changes, events, payments, variants] = await Promise.all([
    db().designRequestFile.findMany({
      where: { requestId },
      select: {
        id: true,
        purpose: true,
        objectKey: true,
        mimeType: true,
        width: true,
        height: true,
        sizeBytes: true,
        deletedAt: true,
      },
      orderBy: { createdAt: "asc" },
    }),
    db().designRequestReference.findMany({
      where: { requestId },
      select: { kind: true, designId: true, fileId: true, position: true },
      orderBy: { position: "asc" },
    }),
    db().designRequestQuote.findMany({
      where: { requestId },
      select: {
        id: true,
        version: true,
        linesJson: true,
        totalMinor: true,
        status: true,
        sentAt: true,
        acceptedAt: true,
      },
      orderBy: { version: "desc" },
    }),
    db().designProof.findMany({
      where: { requestId },
      select: {
        id: true,
        version: true,
        side: true,
        objectKey: true,
        mimeType: true,
        sentAt: true,
        deletedAt: true,
        createdAt: true,
      },
      orderBy: { version: "desc" },
    }),
    db().designRequestChange.findMany({
      where: { requestId },
      select: { id: true, proofId: true, comment: true, status: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    }),
    db().designRequestEvent.findMany({
      where: { requestId },
      select: { actor: true, type: true, detail: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    db().designRequestPayment.findMany({
      where: { requestId, status: "PAID" },
      select: { amountMinor: true },
    }),
    sizeLabels([row.catalogVariantId]),
  ]);

  const designIds = references.map((r) => r.designId).filter((id): id is string => Boolean(id));
  const designs =
    designIds.length > 0
      ? await db().design.findMany({
          where: { id: { in: designIds } },
          select: { id: true, slug: true, title: true },
        })
      : [];
  const designById = new Map(designs.map((d) => [d.id, d]));

  const variant = row.catalogVariantId ? variants.get(row.catalogVariantId) ?? null : null;
  // The double-sided multiplier comes from the chosen size's product, or, for a custom size,
  // from the in-house "Custom keepsake" product.
  const product = await db().catalogProduct.findFirst({
    where: variant ? { id: variant.productId } : { slug: CUSTOM_KEEPSAKE_PRODUCT_SLUG },
    select: { id: true, doubleSidedMultiplierBps: true },
  });

  return {
    id: row.id,
    requestNumber: row.requestNumber,
    tier: row.tier as RequestTier,
    status: row.status as DesignRequestStatus,
    customerName: row.customerName,
    email: row.email,
    sizeLabel: variant ? variant.size ?? "One size" : null,
    customWidthMm: row.customWidthMm,
    customHeightMm: row.customHeightMm,
    createdAt: row.createdAt,
    phone: row.phone,
    division: row.division,
    occasion: row.occasion,
    catalogVariantId: row.catalogVariantId,
    sides: row.sides === "double" ? "double" : "single",
    names: row.names,
    eventDate: row.eventDate,
    verseText: row.verseText,
    language: row.language,
    notes: row.notes,
    internalNotes: row.internalNotes,
    closeReason: row.closeReason,
    linkTokenHash: row.linkTokenHash,
    linkExpiresAt: row.linkExpiresAt,
    acceptedQuoteId: row.acceptedQuoteId,
    approvedProofId: row.approvedProofId,
    approvedAt: row.approvedAt,
    reminderSentAt: row.reminderSentAt,
    closedAt: row.closedAt,
    doubleSidedMultiplierBps: product?.doubleSidedMultiplierBps ?? null,
    catalogBaseMinor: variant ? variant.baseRetailMinor : null,
    paidDepositsMinor: payments.reduce((sum, p) => sum + p.amountMinor, 0n),
    files: files.map((f) => ({ ...f, purpose: f.purpose === "REFERENCE" ? "REFERENCE" : "PHOTO" })),
    references: references.map((r) => {
      const design = r.designId ? designById.get(r.designId) : undefined;
      return {
        kind: r.kind === "UPLOAD" ? "UPLOAD" : "CATALOG_DESIGN",
        position: r.position,
        design: design ? { slug: design.slug, title: design.title } : null,
        fileId: r.fileId,
      };
    }),
    quotes: quotes.map(
      (q): QuoteRow => ({
        id: q.id,
        version: q.version,
        lines: parseStoredQuoteLines(q.linesJson) ?? [],
        totalMinor: q.totalMinor,
        status: q.status as QuoteStatus,
        sentAt: q.sentAt,
        acceptedAt: q.acceptedAt,
      })
    ),
    proofs: proofs.map((p): ProofRow => ({ ...p, side: p.side === "back" ? "back" : "front" })),
    changes,
    events: events as EventRow[],
  };
}

/** The quote and link changes that can ride along with a write on the request row. */
async function applyExtras(
  tx: Tables,
  requestId: string,
  extras: Pick<StatusMove, "sendQuoteId" | "acceptQuoteId" | "supersedeSentQuotes">,
  at: Date
): Promise<void> {
  if (extras.supersedeSentQuotes) {
    await tx.designRequestQuote.updateMany({
      where: { requestId, status: "SENT" },
      data: { status: "SUPERSEDED" },
    });
  }
  if (extras.sendQuoteId) {
    await tx.designRequestQuote.updateMany({
      where: { requestId, status: "SENT", id: { not: extras.sendQuoteId } },
      data: { status: "SUPERSEDED" },
    });
    const sent = await tx.designRequestQuote.updateMany({
      where: { id: extras.sendQuoteId, requestId, status: "DRAFT" },
      data: { status: "SENT", sentAt: at },
    });
    if (sent.count !== 1) throw new Lost();
  }
  if (extras.acceptQuoteId) {
    // Only a quote that is still SENT can be accepted: a withdrawn or replaced one cannot.
    const accepted = await tx.designRequestQuote.updateMany({
      where: { id: extras.acceptQuoteId, requestId, status: "SENT" },
      data: { status: "ACCEPTED", acceptedAt: at },
    });
    if (accepted.count !== 1) throw new Lost();
    await tx.designRequestQuote.updateMany({
      where: { requestId, status: "ACCEPTED", id: { not: extras.acceptQuoteId } },
      data: { status: "SUPERSEDED" },
    });
  }
}

export const prismaWorkflowStore: CustomOrderWorkflowStore = {
  async getSettings() {
    const row = await db().customOrderSettings.findFirst({
      where: { id: SETTINGS_ROW_ID },
      select: SETTINGS_SELECT,
    });
    return row ?? DEFAULT_CUSTOM_ORDER_SETTINGS;
  },

  async saveSettings(values, event) {
    await db().$transaction(async (tx) => {
      await tx.customOrderSettings.upsert({
        where: { id: SETTINGS_ROW_ID },
        update: { ...values },
        create: { id: SETTINGS_ROW_ID, ...values },
      });
      await tx.designRequestEvent.create({ data: eventData(null, event), select: { id: true } });
    });
  },

  async listRequests(filter) {
    const where: Where = filter.status ? { status: filter.status } : {};
    const [rows, total] = await Promise.all([
      db().designRequest.findMany({
        where,
        select: SUMMARY_SELECT,
        orderBy: { createdAt: "desc" },
        take: filter.pageSize,
        skip: (filter.page - 1) * filter.pageSize,
      }),
      db().designRequest.count({ where }),
    ]);
    const variants = await sizeLabels(rows.map((r) => r.catalogVariantId));
    return {
      total,
      rows: rows.map((row): RequestSummary => {
        const variant = row.catalogVariantId ? variants.get(row.catalogVariantId) : undefined;
        return {
          id: row.id,
          requestNumber: row.requestNumber,
          tier: row.tier as RequestTier,
          status: row.status as DesignRequestStatus,
          customerName: row.customerName,
          email: row.email,
          sizeLabel: variant ? variant.size ?? "One size" : null,
          customWidthMm: row.customWidthMm,
          customHeightMm: row.customHeightMm,
          createdAt: row.createdAt,
        };
      }),
    };
  },

  getRequest(id) {
    return loadDetail({ id });
  },

  findRequestByTokenHash(tokenHash) {
    return loadDetail({ linkTokenHash: tokenHash });
  },

  updateBrief(requestId, allowed, patch, event) {
    return attempt(async (tx) => {
      const updated = await tx.designRequest.updateMany({
        where: { id: requestId, status: { in: [...allowed] } },
        data: {
          catalogVariantId: patch.catalogVariantId,
          customWidthMm: patch.customWidthMm,
          customHeightMm: patch.customHeightMm,
          sides: patch.sides,
          names: patch.names,
          eventDate: patch.eventDate,
          verseText: patch.verseText,
        },
      });
      if (updated.count !== 1) throw new Lost();
      await tx.designRequestEvent.create({ data: eventData(requestId, event), select: { id: true } });
    });
  },

  saveInternalNotes(requestId, notes, event) {
    return attempt(async (tx) => {
      const updated = await tx.designRequest.updateMany({
        where: { id: requestId },
        data: { internalNotes: notes },
      });
      if (updated.count !== 1) throw new Lost();
      await tx.designRequestEvent.create({ data: eventData(requestId, event), select: { id: true } });
    });
  },

  async saveDraftQuote(requestId, lines, totalMinor, event) {
    const linesJson = serializeQuoteLines(lines);
    for (let tries = 0; tries < 3; tries++) {
      const newest = await db().designRequestQuote.findFirst({
        where: { requestId },
        select: { id: true, version: true, status: true },
        orderBy: { version: "desc" },
      });
      if (newest && newest.status === "DRAFT") {
        // Still a draft: rewrite it, but only while it is one (it may be sent meanwhile).
        const updated = await db().designRequestQuote.updateMany({
          where: { id: newest.id, status: "DRAFT" },
          data: { linesJson, totalMinor },
        });
        if (updated.count === 1) {
          await db().designRequestEvent.create({ data: eventData(requestId, event), select: { id: true } });
          return { id: newest.id, version: newest.version };
        }
        continue;
      }
      const version = (newest?.version ?? 0) + 1;
      try {
        const created = await db().designRequestQuote.create({
          data: { requestId, version, linesJson, totalMinor, status: "DRAFT" },
          select: { id: true },
        });
        await db().designRequestEvent.create({ data: eventData(requestId, event), select: { id: true } });
        return { id: created.id, version };
      } catch (error: unknown) {
        // Two saves at once chose the same version number: read again and retry.
        if (!isUniqueViolation(error)) throw error;
      }
    }
    throw new Error("Could not save the quote");
  },

  moveStatus(move) {
    return attempt(async (tx) => {
      const data: Partial<DesignRequestCols> = { status: move.to };
      if (move.newTokenHash) data.linkTokenHash = move.newTokenHash;
      if (move.closeReason !== undefined) data.closeReason = move.closeReason;
      if (move.closing) {
        data.closedAt = move.closing.closedAt;
        data.linkExpiresAt = move.closing.linkExpiresAt;
      }
      if (move.acceptQuoteId) data.acceptedQuoteId = move.acceptQuoteId;
      if (move.approval) {
        data.approvedProofId = move.approval.proofId;
        data.approvedAt = move.at;
        data.approvedByEmail = move.approval.byEmail;
      }
      if (move.clearApproval) {
        data.approvedProofId = null;
        data.approvedAt = null;
        data.approvedByEmail = null;
      }
      // The expected status is part of the write: of two attempts only one matches.
      const moved = await tx.designRequest.updateMany({
        where: { id: move.requestId, status: move.from },
        data,
      });
      if (moved.count !== 1) throw new Lost();
      await applyExtras(tx, move.requestId, move, move.at);
      if (move.sendProofVersion !== undefined) {
        const sent = await tx.designProof.updateMany({
          where: { requestId: move.requestId, version: move.sendProofVersion, sentAt: null, deletedAt: null },
          data: { sentAt: move.at },
        });
        if (sent.count < 1) throw new Lost();
        await tx.designRequestChange.updateMany({
          where: { requestId: move.requestId, status: "OPEN" },
          data: { status: "DONE" },
        });
      }
      if (move.change) {
        await tx.designRequestChange.create({
          data: {
            requestId: move.requestId,
            proofId: move.change.proofId,
            comment: move.change.comment,
            status: "OPEN",
          },
          select: { id: true },
        });
      }
      await tx.designRequestEvent.create({
        data: eventData(move.requestId, move.event, move.at),
        select: { id: true },
      });
    });
  },

  touchRequest(requestId, expected, extras, at, event) {
    return attempt(async (tx) => {
      const data: Partial<DesignRequestCols> = {};
      if (extras.newTokenHash) data.linkTokenHash = extras.newTokenHash;
      if (extras.acceptQuoteId) data.acceptedQuoteId = extras.acceptQuoteId;
      const touched = await tx.designRequest.updateMany({
        where: { id: requestId, status: expected },
        // An update with nothing to set still checks the status and locks the row.
        data: Object.keys(data).length > 0 ? data : { status: expected },
      });
      if (touched.count !== 1) throw new Lost();
      await applyExtras(tx, requestId, extras, at);
      await tx.designRequestEvent.create({ data: eventData(requestId, event, at), select: { id: true } });
    });
  },

  async addProof(requestId, proof, event) {
    for (let tries = 0; tries < 3; tries++) {
      const existing = await db().designProof.findMany({
        where: { requestId, deletedAt: null },
        select: { version: true, side: true, sentAt: true },
        orderBy: { version: "desc" },
      });
      const newest = existing.reduce((max, p) => Math.max(max, p.version), 0);
      const newestRows = existing.filter((p) => p.version === newest);
      const joinsNewest =
        newest > 0 &&
        newestRows.every((p) => p.sentAt === null) &&
        !newestRows.some((p) => p.side === proof.side);
      const version = joinsNewest ? newest : newest + 1;
      try {
        const created = await db().designProof.create({
          data: {
            requestId,
            version,
            side: proof.side satisfies ProofSide,
            objectKey: proof.objectKey,
            mimeType: proof.mimeType,
            sha256: proof.sha256,
          },
          select: { id: true },
        });
        await db().designRequestEvent.create({ data: eventData(requestId, event), select: { id: true } });
        return { id: created.id, version };
      } catch (error: unknown) {
        if (!isUniqueViolation(error)) throw error;
      }
    }
    throw new Error("Could not save the design image");
  },

  async removeUnsentProof(requestId, proofId, event) {
    const proof = await db().designProof.findFirst({
      where: { id: proofId, requestId, sentAt: null },
      select: { id: true, objectKey: true },
    });
    if (!proof) return null;
    const removed = await db().designProof.deleteMany({ where: { id: proofId, requestId, sentAt: null } });
    if (removed.count !== 1) return null;
    await db().designRequestEvent.create({ data: eventData(requestId, event), select: { id: true } });
    return proof.objectKey;
  },

  async listClosedRequestsWithFiles(statuses, closedBefore, limit) {
    const rows = await db().designRequest.findMany({
      where: {
        status: { in: [...statuses] },
        closedAt: { lt: closedBefore },
        OR: [{ files: { some: { deletedAt: null } } }, { proofs: { some: { deletedAt: null } } }],
      },
      select: { id: true, status: true, closedAt: true },
      orderBy: { closedAt: "asc" },
      take: limit,
    });
    const result: ClosedRequestFiles[] = [];
    for (const row of rows) {
      const files = await this.getRequestFiles(row.id);
      if (files) result.push(files);
    }
    return result;
  },

  async getRequestFiles(requestId) {
    const row = await db().designRequest.findFirst({
      where: { id: requestId },
      select: { id: true, status: true, closedAt: true },
    });
    if (!row) return null;
    const [files, proofs] = await Promise.all([
      db().designRequestFile.findMany({
        where: { requestId, deletedAt: null },
        select: { id: true, objectKey: true },
      }),
      db().designProof.findMany({
        where: { requestId, deletedAt: null },
        select: { id: true, objectKey: true },
      }),
    ]);
    return {
      requestId: row.id,
      status: row.status as DesignRequestStatus,
      closedAt: row.closedAt,
      files,
      proofs,
    };
  },

  async markFilesDeleted(requestId, fileIds, proofIds, at, event) {
    await db().$transaction(async (tx) => {
      if (fileIds.length > 0) {
        await tx.designRequestFile.updateMany({
          where: { requestId, id: { in: [...fileIds] }, deletedAt: null },
          data: { deletedAt: at },
        });
      }
      if (proofIds.length > 0) {
        await tx.designProof.updateMany({
          where: { requestId, id: { in: [...proofIds] }, deletedAt: null },
          data: { deletedAt: at },
        });
      }
      await tx.designRequestEvent.create({ data: eventData(requestId, event, at), select: { id: true } });
    });
  },

  async listAwaitingDeposit(limit) {
    const rows = await db().designRequest.findMany({
      where: { status: "AWAITING_DEPOSIT" },
      select: { id: true, requestNumber: true, email: true, customerName: true, reminderSentAt: true },
      orderBy: { createdAt: "asc" },
      take: limit,
    });
    if (rows.length === 0) return [];
    const quotes = await db().designRequestQuote.findMany({
      where: { requestId: { in: rows.map((r) => r.id) }, status: "SENT" },
      select: { requestId: true, sentAt: true, version: true },
      orderBy: { version: "desc" },
    });
    return rows.map((row): AwaitingDepositRow => {
      const quote = quotes.find((q) => q.requestId === row.id);
      return { ...row, waitingSince: quote?.sentAt ?? null };
    });
  },

  markReminderSent(requestId, newTokenHash, at, event) {
    return attempt(async (tx) => {
      const marked = await tx.designRequest.updateMany({
        where: { id: requestId, status: "AWAITING_DEPOSIT", reminderSentAt: null },
        data: { reminderSentAt: at, linkTokenHash: newTokenHash },
      });
      if (marked.count !== 1) throw new Lost();
      await tx.designRequestEvent.create({ data: eventData(requestId, event, at), select: { id: true } });
    });
  },

  listUnclaimedUploads(before, limit) {
    return db().designRequestUpload.findMany({
      where: { claimedAt: null, deletedAt: null, createdAt: { lt: before } },
      select: { id: true, objectKey: true },
      orderBy: { createdAt: "asc" },
      take: limit,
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
