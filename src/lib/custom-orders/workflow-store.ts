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
import { sizeLabel } from "@/lib/catalog/sizeLabel";
import { loadVariantDimensions } from "@/lib/catalog/variantDimensions";
import { creditedDepositsMinor } from "./deposit";
import { proofSetFingerprint } from "./workflow";
import { parseStoredQuoteLines, serializeQuoteLines, type StoredQuoteLine } from "./quote";
import { planProofUpload } from "./proof-plan";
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
  templateId: string | null;
  freeSwapsUsed: number;
  depositPercentAtSubmit: number | null;
  freePhotoSwapsAtSubmit: number | null;
  maxPhotoSwapsAtSubmit: number | null;
  extraPhotoSwaps: number;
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
  orderId: string | null;
  internalNotes: string | null;
  closeReason: string | null;
  reminderSentAt: Date | null;
  createdAt: Date;
  closedAt: Date | null;
  heldAt: Date | null;
  quoteNeedsReview: boolean;
  fileDeleteTries: number;
}

interface DesignRequestFileCols {
  id: string;
  requestId: string;
  purpose: string;
  objectKey: string;
  mimeType: string;
  sha256: string;
  width: number;
  height: number;
  sizeBytes: number;
  replacedAt: Date | null;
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
  id: string;
  requestId: string;
  kind: string;
  amountMinor: bigint;
  status: string;
  paidAt: Date | null;
  createdAt: Date;
}

/** Added by migration 0028 (Wave 4b / W4A-L2). Tolerant reader when absent. */
interface DesignRequestPaymentCreditCols {
  paymentId: string;
  requestId: string;
  creditedMinor: bigint;
}

interface OrderCols {
  id: string;
  orderNumber: string;
}

interface LedgerTransactionCols {
  id: string;
  referenceType: string | null;
  referenceId: string | null;
}

interface LedgerPostingCols {
  transactionId: string;
  amountMinor: bigint;
}

interface DesignRequestChangeCols {
  id: string;
  requestId: string;
  proofId: string;
  comment: string;
  newPhotoId: string | null;
  free: boolean;
  status: string;
  createdAt: Date;
}

/** Added by migration 0010. Read only here. */
interface DesignTemplateCols {
  id: string;
  designId: string;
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
  sessionId: string;
  objectKey: string;
  purpose: string;
  sizeBytes: number;
  createdAt: Date;
  claimedAt: Date | null;
  deletedAt: Date | null;
  deleteTries: number;
}

/** A counter column raised by one, without reading it first. */
type Raise<C, K extends keyof C> = { [P in K]?: { increment: number } };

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
  updateMany(args: {
    where: Where;
    data: Partial<C> | Raise<C, Extract<keyof C, "fileDeleteTries" | "deleteTries" | "extraPhotoSwaps">>;
  }): Promise<{ count: number }>;
  deleteMany(args: { where: Where }): Promise<{ count: number }>;
  upsert(args: { where: Where; update: Partial<C>; create: Partial<C> }): Promise<unknown>;
}

interface Tables {
  designRequest: Table<DesignRequestCols>;
  designRequestFile: Table<DesignRequestFileCols>;
  designRequestReference: Table<DesignRequestReferenceCols>;
  designRequestQuote: Table<DesignRequestQuoteCols>;
  designRequestPayment: Table<DesignRequestPaymentCols>;
  designRequestPaymentCredit?: Table<DesignRequestPaymentCreditCols>;
  order: Table<OrderCols>;
  ledgerTransaction?: Table<LedgerTransactionCols>;
  ledgerPosting?: Table<LedgerPostingCols>;
  designRequestChange: Table<DesignRequestChangeCols>;
  designProof: Table<DesignProofCols>;
  designRequestEvent: Table<DesignRequestEventCols>;
  designRequestUpload: Table<DesignRequestUploadCols>;
  designTemplate: Table<DesignTemplateCols>;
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

function isPaymentCreditSchemaMissing(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  if (typeof error !== "object" || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return code === "P2021" || code === "P2022";
}

const CREDIT_SCHEMA_BACKOFF_MS = 60_000;
let paymentCreditMissingUntil = 0;

/**
 * Tolerant reader for migration 0028 (`DesignRequestPaymentCredit`, Wave 4b / W4A-L2).
 * When code deploys ahead of migration 0028, falls back to empty Map for 60s so existing
 * chronological floor replay continues seamlessly without errors.
 */
async function loadPaymentCreditsSafe(paymentIds: readonly string[]): Promise<Map<string, bigint>> {
  if (paymentIds.length === 0) return new Map();
  if (Date.now() < paymentCreditMissingUntil) return new Map();
  const table = db().designRequestPaymentCredit;
  if (!table || typeof table.findMany !== "function") {
    paymentCreditMissingUntil = Date.now() + CREDIT_SCHEMA_BACKOFF_MS;
    return new Map();
  }
  try {
    const rows = await table.findMany({
      where: { paymentId: { in: [...paymentIds] } },
      select: { paymentId: true, creditedMinor: true },
    });
    return new Map(rows.map((r) => [r.paymentId, r.creditedMinor]));
  } catch (error: unknown) {
    if (isPaymentCreditSchemaMissing(error)) {
      paymentCreditMissingUntil = Date.now() + CREDIT_SCHEMA_BACKOFF_MS;
      return new Map();
    }
    throw error;
  }
}

/**
 * Loads cumulative refunded amounts per custom payment from `CUSTOM_REFUND` ledger postings
 * (Wave 4b audit W4B-C2) so partial deposit refunds immediately reduce credited deposits.
 */
async function loadPaymentRefundsSafe(paymentIds: readonly string[]): Promise<Map<string, bigint>> {
  if (paymentIds.length === 0) return new Map();
  const txTable = db().ledgerTransaction;
  const postTable = db().ledgerPosting;
  if (!txTable || !postTable || typeof txTable.findMany !== "function") return new Map();
  const refundTxs = await txTable.findMany({
    where: { referenceType: "CUSTOM_REFUND", referenceId: { in: [...paymentIds] } },
    select: { id: true, referenceId: true },
  });
  if (refundTxs.length === 0) return new Map();
  const txToPayment = new Map<string, string>();
  for (const r of refundTxs) {
    if (r.referenceId) txToPayment.set(r.id, r.referenceId);
  }
  const postings = await postTable.findMany({
    where: { transactionId: { in: refundTxs.map((r) => r.id) } },
    select: { transactionId: true, amountMinor: true },
  });
  const totals = new Map<string, bigint>();
  for (const p of postings) {
    if (p.amountMinor <= 0n) continue;
    const payId = txToPayment.get(p.transactionId);
    if (!payId) continue;
    totals.set(payId, (totals.get(payId) ?? 0n) + p.amountMinor);
  }
  return totals;
}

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
  heldAt: true,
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
  orderId: true,
  reminderSentAt: true,
  closedAt: true,
  quoteNeedsReview: true,
  templateId: true,
  freeSwapsUsed: true,
  depositPercentAtSubmit: true,
  freePhotoSwapsAtSubmit: true,
  maxPhotoSwapsAtSubmit: true,
  extraPhotoSwaps: true,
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

/** A chosen catalog size with its label: "Small · 4 × 4 in (10 × 10 cm)", or just the name. */
type SizedVariant = CatalogVariantCols & { label: string };

async function sizeLabels(ids: Array<string | null>): Promise<Map<string, SizedVariant>> {
  const wanted = [...new Set(ids.filter((id): id is string => typeof id === "string"))];
  if (wanted.length === 0) return new Map();
  const [rows, dimensions] = await Promise.all([
    db().catalogVariant.findMany({
      where: { id: { in: wanted } },
      select: { id: true, size: true, baseRetailMinor: true, productId: true },
    }),
    // Read on its own so the query above keeps to columns older than migration 0009.
    loadVariantDimensions(wanted),
  ]);
  return new Map(
    rows.map((row) => [
      row.id,
      { ...row, label: sizeLabel(row.size ?? "One size", dimensions.get(row.id)) },
    ])
  );
}

async function loadDetail(where: Where): Promise<RequestDetail | null> {
  const row = await db().designRequest.findFirst({ where, select: DETAIL_SELECT });
  if (!row) return null;
  const requestId = row.id;
  const [files, references, quotes, proofs, changes, recentEvents, approvalEvents, payments, variants] = await Promise.all([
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
        replacedAt: true,
        createdAt: true,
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
        sha256: true,
        sentAt: true,
        deletedAt: true,
        createdAt: true,
      },
      orderBy: { version: "desc" },
    }),
    db().designRequestChange.findMany({
      where: { requestId },
      select: { id: true, proofId: true, comment: true, status: true, createdAt: true, free: true, newPhotoId: true },
      orderBy: { createdAt: "desc" },
    }),
    db().designRequestEvent.findMany({
      where: { requestId },
      select: { actor: true, type: true, detail: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    // Always fetch latest approval / reopen events outside the take:100 window (audit W4A-M2).
    db().designRequestEvent.findMany({
      where: { requestId, type: { in: ["DESIGN_APPROVED", "REOPENED"] } },
      select: { actor: true, type: true, detail: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 4,
    }),
    db().designRequestPayment.findMany({
      where: { requestId, status: "PAID" },
      select: { id: true, kind: true, amountMinor: true, paidAt: true, createdAt: true },
      orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }],
    }),
    sizeLabels([row.catalogVariantId]),
  ]);

  const paymentIds = payments.map((p) => p.id);
  const [paymentCredits, paymentRefunds] = await Promise.all([
    loadPaymentCreditsSafe(paymentIds),
    loadPaymentRefundsSafe(paymentIds),
  ]);
  const linkedOrder = row.orderId
    ? await db().order.findFirst({
        where: { id: row.orderId },
        select: { id: true, orderNumber: true },
      })
    : null;

  const designIds = references.map((r) => r.designId).filter((id): id is string => Boolean(id));
  const designs =
    designIds.length > 0
      ? await db().design.findMany({
          where: { id: { in: designIds } },
          select: { id: true, slug: true, title: true },
        })
      : [];
  const designById = new Map(designs.map((d) => [d.id, d]));

  // Personalized: the template and its design, for the admin's page.
  let template: RequestDetail["template"] = null;
  if (row.templateId) {
    const found = await db().designTemplate.findFirst({
      where: { id: row.templateId },
      select: { id: true, designId: true },
    });
    const design = found
      ? await db().design.findFirst({ where: { id: found.designId }, select: { id: true, slug: true, title: true } })
      : null;
    if (found && design) {
      template = { id: found.id, designId: design.id, designSlug: design.slug, designTitle: design.title };
    }
  }

  const variant = row.catalogVariantId ? variants.get(row.catalogVariantId) ?? null : null;
  // The double-sided multiplier comes from the chosen size's product, or, for a custom size,
  // from the in-house "Custom keepsake" product.
  const product = await db().catalogProduct.findFirst({
    where: variant ? { id: variant.productId } : { slug: CUSTOM_KEEPSAKE_PRODUCT_SLUG },
    select: { id: true, doubleSidedMultiplierBps: true },
  });

  const seenEventKeys = new Set(recentEvents.map((e) => `${e.type}:${e.createdAt.getTime()}`));
  const events = [
    ...recentEvents,
    ...approvalEvents.filter((e) => !seenEventKeys.has(`${e.type}:${e.createdAt.getTime()}`)),
  ];

  const acceptedQuote = quotes.find((q) => q.id === row.acceptedQuoteId && q.status === "ACCEPTED") ?? null;
  const paymentsWithCredits = payments.map((p) => ({
    kind: p.kind,
    amountMinor: p.amountMinor,
    creditedMinor: paymentCredits.get(p.id) ?? null,
    refundedMinor: paymentRefunds.get(p.id) ?? 0n,
  }));
  const paidDepositsMinor = acceptedQuote
    ? creditedDepositsMinor(acceptedQuote.totalMinor, paymentsWithCredits)
    : paymentsWithCredits
        .filter((p) => p.kind === "DEPOSIT")
        .reduce((sum, p) => {
          const rem = p.amountMinor > p.refundedMinor ? p.amountMinor - p.refundedMinor : 0n;
          const eff = p.creditedMinor !== null && p.creditedMinor < rem ? p.creditedMinor : rem;
          return sum + eff;
        }, 0n);

  return {
    id: row.id,
    requestNumber: row.requestNumber,
    tier: row.tier as RequestTier,
    status: row.status as DesignRequestStatus,
    customerName: row.customerName,
    email: row.email,
    sizeLabel: variant ? variant.label : null,
    customWidthMm: row.customWidthMm,
    customHeightMm: row.customHeightMm,
    createdAt: row.createdAt,
    heldAt: row.heldAt,
    quoteNeedsReview: row.quoteNeedsReview,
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
    orderId: row.orderId,
    orderNumber: linkedOrder?.orderNumber ?? null,
    reminderSentAt: row.reminderSentAt,
    closedAt: row.closedAt,
    doubleSidedMultiplierBps: product?.doubleSidedMultiplierBps ?? null,
    catalogBaseMinor: variant ? variant.baseRetailMinor : null,
    paidDepositsMinor,
    freeSwapsUsed: row.freeSwapsUsed,
    depositPercentAtSubmit: row.depositPercentAtSubmit,
    freePhotoSwapsAtSubmit: row.freePhotoSwapsAtSubmit,
    maxPhotoSwapsAtSubmit: row.maxPhotoSwapsAtSubmit,
    extraPhotoSwaps: row.extraPhotoSwaps,
    template,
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
    // A freshly sent quote answers any "the brief changed" warning.
    await tx.designRequest.updateMany({ where: { id: requestId }, data: { quoteNeedsReview: false } });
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
    const where: Where = {
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.tier ? { tier: filter.tier } : {}),
    };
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
          sizeLabel: variant ? variant.label : null,
          customWidthMm: row.customWidthMm,
          customHeightMm: row.customHeightMm,
          createdAt: row.createdAt,
          heldAt: row.heldAt,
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
      // The brief changed under a quote the customer has seen: flag the price for review.
      const seen = await tx.designRequestQuote.count({
        where: { requestId, status: { in: ["SENT", "ACCEPTED"] } },
      });
      if (seen > 0) {
        await tx.designRequest.updateMany({ where: { id: requestId }, data: { quoteNeedsReview: true } });
      }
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

  async saveDraftQuote(requestId, allowed, lines, totalMinor, event) {
    const linesJson = serializeQuoteLines(lines);
    for (let tries = 0; tries < 3; tries++) {
      let saved: { id: string; version: number } | null = null;
      let retry = false;
      try {
        const inTime = await attempt(async (tx) => {
          // Writing the row (to itself) checks the status and holds the row until we are done.
          const held = await tx.designRequest.updateMany({
            where: { id: requestId, status: { in: [...allowed] } },
            data: { id: requestId },
          });
          if (held.count !== 1) throw new Lost();
          const newest = await tx.designRequestQuote.findFirst({
            where: { requestId },
            select: { id: true, version: true, status: true },
            orderBy: { version: "desc" },
          });
          if (newest && newest.status === "DRAFT") {
            // Still a draft: rewrite it. A sent quote is never rewritten.
            const updated = await tx.designRequestQuote.updateMany({
              where: { id: newest.id, status: "DRAFT" },
              data: { linesJson, totalMinor },
            });
            if (updated.count !== 1) throw new Lost();
            saved = { id: newest.id, version: newest.version };
          } else {
            const version = (newest?.version ?? 0) + 1;
            const created = await tx.designRequestQuote.create({
              data: { requestId, version, linesJson, totalMinor, status: "DRAFT" },
              select: { id: true },
            });
            saved = { id: created.id, version };
          }
          await tx.designRequestEvent.create({ data: eventData(requestId, event), select: { id: true } });
        });
        if (!inTime) return null;
      } catch (error: unknown) {
        // Two saves at once chose the same version number: read again and retry.
        if (!isUniqueViolation(error)) throw error;
        retry = true;
      }
      if (!retry) return saved;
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
      if (move.photoSwap?.free) data.freeSwapsUsed = move.photoSwap.expectFreeSwapsUsed + 1;
      // The expected status is part of the write: of two attempts only one matches.
      const moved = await tx.designRequest.updateMany({
        where: {
          id: move.requestId,
          status: move.from,
          ...(move.from === "APPROVED" ? { orderId: null } : {}),
          ...(move.expectTokenHash ? { linkTokenHash: move.expectTokenHash } : {}),
          // A held request is not answered, changed or expired (review PT-H1).
          ...(move.expectNotHeld ? { heldAt: null } : {}),
          // A photo swap counts against the number of free swaps the order showed when it
          // was decided: two swaps sent together cannot both be free.
          ...(move.photoSwap ? { freeSwapsUsed: move.photoSwap.expectFreeSwapsUsed } : {}),
        },
        data,
      });
      if (moved.count !== 1) throw new Lost();
      if (move.expectNoSentQuote) {
        const waiting = await tx.designRequestQuote.count({ where: { requestId: move.requestId, status: "SENT" } });
        if (waiting > 0) throw new Lost();
      }
      if (move.expectLatestSentProof) {
        const expected = move.expectLatestSentProof;
        const shownRows = await tx.designProof.findMany({
          where: {
            requestId: move.requestId,
            version: expected.version,
            sentAt: { not: null },
            deletedAt: null,
          },
          select: { id: true, version: true, side: true, sha256: true },
        });
        const hasExpectedId = shownRows.some((r) => r.id === expected.id);
        const newer = await tx.designProof.count({
          where: {
            requestId: move.requestId,
            version: { gt: expected.version },
            sentAt: { not: null },
            deletedAt: null,
          },
        });
        if (!hasExpectedId || newer > 0) throw new Lost();
        if (expected.fingerprint) {
          const canonical = proofSetFingerprint(
            shownRows.map((r) => ({ ...r, side: r.side === "back" ? "back" : "front" }))
          );
          if (canonical !== expected.fingerprint) throw new Lost();
        }
      }
      // Audit W4A-C4: never withdraw an AWAITING_DEPOSIT quote if a PAID deposit arrived concurrently,
      // and void any PENDING deposit/change payments whenever quotes are superseded or request closes.
      if (move.from === "AWAITING_DEPOSIT" && move.to === "SUBMITTED") {
        const paidCount = await tx.designRequestPayment.count({
          where: { requestId: move.requestId, status: "PAID" },
        });
        if (paidCount > 0) throw new Lost();
      }
      if (move.from === "APPROVED" && (move.to === "IN_DESIGN" || move.to === "CANCELLED")) {
        const paidBalance = await tx.designRequestPayment.count({
          where: { requestId: move.requestId, kind: "BALANCE", status: { in: ["PAID", "DISPUTED"] } },
        });
        if (paidBalance > 0) throw new Lost();
      }
      if (
        move.supersedeSentQuotes ||
        move.sendQuoteId ||
        move.clearApproval ||
        move.closing ||
        move.to === "CANCELLED" ||
        move.to === "EXPIRED" ||
        move.to === "SUBMITTED"
      ) {
        await tx.designRequestPayment.updateMany({
          where: { requestId: move.requestId, status: "PENDING" },
          data: { status: "VOID" },
        });
      }
      await applyExtras(tx, move.requestId, move, move.at);
      if (move.sendProofVersion !== undefined) {
        const sent = await tx.designProof.updateMany({
          where: { requestId: move.requestId, version: move.sendProofVersion, sentAt: null, deletedAt: null },
          data: { sentAt: move.at },
        });
        if (sent.count < 1) throw new Lost();
        if (move.sendProofCount !== undefined && sent.count !== move.sendProofCount) throw new Lost();
        // Audit W4A-M4: mark both OPEN and PAID changes DONE once the revised proof is sent.
        await tx.designRequestChange.updateMany({
          where: { requestId: move.requestId, status: { in: ["OPEN", "PAID"] } },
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
      if (move.photoSwap) {
        const swap = move.photoSwap;
        const keys = swap.files.map((file) => file.objectKey);
        // One stored image belongs to one request: an upload ticket cannot be used twice.
        const reused = await tx.designRequestFile.count({ where: { objectKey: { in: keys } } });
        if (swap.files.length === 0 || reused > 0) throw new Lost();
        await tx.designRequestFile.updateMany({
          where: { requestId: move.requestId, purpose: "PHOTO", replacedAt: null },
          data: { replacedAt: move.at },
        });
        for (const file of swap.files) {
          await tx.designRequestFile.create({
            data: {
              id: file.id,
              requestId: move.requestId,
              purpose: "PHOTO",
              objectKey: file.objectKey,
              mimeType: file.mimeType,
              sha256: file.sha256,
              width: file.width,
              height: file.height,
              sizeBytes: file.sizeBytes,
              createdAt: move.at,
            },
            select: { id: true },
          });
        }
        await tx.designRequestUpload.updateMany({
          where: { objectKey: { in: keys }, claimedAt: null },
          data: { claimedAt: move.at },
        });
        await tx.designRequestChange.create({
          data: {
            requestId: move.requestId,
            proofId: swap.proofId,
            comment: swap.comment,
            status: "OPEN",
            free: swap.free,
            newPhotoId: swap.files[0].id,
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
        where: {
          id: requestId,
          status: expected,
          ...(extras.expectTokenHash ? { linkTokenHash: extras.expectTokenHash } : {}),
          ...(extras.expectNotHeld ? { heldAt: null } : {}),
        },
        // An update with nothing to set still checks the status and locks the row.
        data: Object.keys(data).length > 0 ? data : { status: expected },
      });
      if (touched.count !== 1) throw new Lost();
      // Audit W4B-M3: void PENDING payments whenever quotes are sent, superseded, or accepted via touchRequest.
      if (extras.sendQuoteId || extras.supersedeSentQuotes || extras.acceptQuoteId) {
        await tx.designRequestPayment.updateMany({
          where: { requestId, status: "PENDING" },
          data: { status: "VOID" },
        });
      }
      await applyExtras(tx, requestId, extras, at);
      await tx.designRequestEvent.create({ data: eventData(requestId, event, at), select: { id: true } });
    });
  },

  setLinkToken(requestId, expectHash, newHash, at, event) {
    return attempt(async (tx) => {
      const set = await tx.designRequest.updateMany({
        where: { id: requestId, linkTokenHash: expectHash },
        data: { linkTokenHash: newHash },
      });
      if (set.count !== 1) throw new Lost();
      await tx.designRequestEvent.create({ data: eventData(requestId, event, at), select: { id: true } });
    });
  },

  releaseHeld(requestId, at, event) {
    return attempt(async (tx) => {
      const released = await tx.designRequest.updateMany({
        where: { id: requestId, heldAt: { not: null } },
        // The reminder mark goes too: the wait for an answer begins now.
        data: { heldAt: null, reminderSentAt: null },
      });
      if (released.count !== 1) throw new Lost();
      // A Personalized request carries its price as "sent" from the moment it was made. The
      // customer hears of it only now, so the unpaid clock starts at the release.
      await tx.designRequestQuote.updateMany({ where: { requestId, status: "SENT" }, data: { sentAt: at } });
      await tx.designRequestEvent.create({ data: eventData(requestId, event, at), select: { id: true } });
    });
  },

  countHeld() {
    return db().designRequest.count({ where: { heldAt: { not: null } } });
  },

  grantExtraPhotoSwap(requestId, allowed, at, event) {
    return attempt(async (tx) => {
      const granted = await tx.designRequest.updateMany({
        where: { id: requestId, tier: "PERSONALIZED", status: { in: [...allowed] } },
        data: { extraPhotoSwaps: { increment: 1 } },
      });
      if (granted.count !== 1) throw new Lost();
      await tx.designRequestEvent.create({ data: eventData(requestId, event, at), select: { id: true } });
    });
  },

  async addProof(requestId, allowed, proof, event) {
    for (let tries = 0; tries < 3; tries++) {
      let saved: { id: string; version: number; replacedObjectKey: string | null } | null = null;
      let retry = false;
      try {
        const inTime = await attempt(async (tx) => {
          // Writing the row (to itself) checks the status and holds the row until we are done.
          const held = await tx.designRequest.updateMany({
            where: { id: requestId, status: { in: [...allowed] } },
            data: { id: requestId },
          });
          if (held.count !== 1) throw new Lost();
          const existing = await tx.designProof.findMany({
            where: { requestId, deletedAt: null },
            select: { id: true, version: true, side: true, objectKey: true, sentAt: true },
            orderBy: { version: "desc" },
          });
          // The same rule the test fake uses (proof-plan.ts).
          const plan = planProofUpload(
            existing.map((p) => ({ ...p, side: p.side === "back" ? "back" : "front" })),
            proof.side
          );
          if (plan.replace) {
            const removed = await tx.designProof.deleteMany({
              where: { id: plan.replace.id, requestId, sentAt: null },
            });
            if (removed.count !== 1) throw new Lost();
          }
          const created = await tx.designProof.create({
            data: {
              requestId,
              version: plan.version,
              side: proof.side satisfies ProofSide,
              objectKey: proof.objectKey,
              mimeType: proof.mimeType,
              sha256: proof.sha256,
            },
            select: { id: true },
          });
          await tx.designRequestEvent.create({ data: eventData(requestId, event), select: { id: true } });
          saved = { id: created.id, version: plan.version, replacedObjectKey: plan.replace?.objectKey ?? null };
        });
        if (!inTime) return null;
      } catch (error: unknown) {
        if (!isUniqueViolation(error)) throw error;
        retry = true;
      }
      if (!retry) return saved;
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
      // Fewest failed deletes first, so one stubborn request cannot hold up the rest.
      orderBy: [{ fileDeleteTries: "asc" }, { closedAt: "asc" }],
      take: limit,
    });
    const result: ClosedRequestFiles[] = [];
    for (const row of rows) {
      const files = await this.getRequestFiles(row.id);
      if (files) result.push(files);
    }
    return result;
  },

  countClosedRequestsWithFiles(statuses, closedBefore) {
    return db().designRequest.count({
      where: {
        status: { in: [...statuses] },
        closedAt: { lt: closedBefore },
        OR: [{ files: { some: { deletedAt: null } } }, { proofs: { some: { deletedAt: null } } }],
      },
    });
  },

  async noteRequestDeleteFailed(requestId) {
    await db().designRequest.updateMany({
      where: { id: requestId },
      data: { fileDeleteTries: { increment: 1 } },
    });
  },

  async getRequestFiles(requestId) {
    const row = await db().designRequest.findFirst({
      where: { id: requestId },
      select: { id: true, status: true, closedAt: true, approvedProofId: true },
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
      approvedProofId: row.approvedProofId,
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
      // A held request has not been written to yet: it is neither reminded nor closed.
      where: { status: "AWAITING_DEPOSIT", heldAt: null },
      select: { id: true, requestNumber: true, tier: true, email: true, customerName: true, reminderSentAt: true },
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
      return { ...row, tier: row.tier as RequestTier, waitingSince: quote?.sentAt ?? null };
    });
  },

  markReminderSent(requestId, newTokenHash, at, event) {
    return attempt(async (tx) => {
      const marked = await tx.designRequest.updateMany({
        where: { id: requestId, status: "AWAITING_DEPOSIT", reminderSentAt: null, heldAt: null },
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
      // Fewest failed deletes first, so one stubborn file cannot hold up the rest.
      orderBy: [{ deleteTries: "asc" }, { createdAt: "asc" }],
      take: limit,
    });
  },

  countUnclaimedUploads(before) {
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

  async markUploadsDeleted(ids, at) {
    if (ids.length === 0) return 0;
    const result = await db().designRequestUpload.updateMany({
      where: { id: { in: [...ids] }, deletedAt: null },
      data: { deletedAt: at },
    });
    return result.count;
  },
};
