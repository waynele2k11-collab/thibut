import "server-only";
/**
 * Server-side fulfillment dispatch, QC, shipment tracking & webhook settlement service
 * (Wave 5 / TB-M06).
 *
 * Security & correctness invariants:
 *  - Narrow tolerant guard for missing migration `0029_production_jobs` (`P2021`/`P2022` or
 *    missing Prisma delegate, 60s backoff — audit W5-L2).
 *  - Evaluates all pre-dispatch gates INSIDE `prisma.$transaction` under an `Order` lock,
 *    reserving the active `ProductionJob` row before invoking any adapter (audit W5-C3, W5-H2).
 *  - Mechanically enforces founder Dec 22 rule: a maker's first order (`completedJobsCount < 1`)
 *    ALWAYS goes `VIA_THIBUT`, and `VIA_THIBUT` jobs cannot be shipped/delivered without
 *    physical `QC_PASSED` by Admin (audit W5-C2).
 *  - Persists ONLY redacted `packetSummaryJson` (zero street/name/email/phone PII — audit W5-M2).
 *  - Split-shipment sync requires ALL physical items to be shipped/delivered before completing
 *    an `Order`, never resurrects refunded/cancelled orders, and sets `closedAt` +
 *    `linkExpiresAt` on delivered custom orders for 365-day retention (audit W5-C1, W5-H3).
 */
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { isArtistOwnedCreatorSlug } from "@/lib/payments/artistRoyaltyGuard";
import {
  claimWebhookEventLease,
  isPrismaUniqueConstraintError,
} from "@/lib/services/stripe/webhookLease";
import { linkExpiryAfterClose } from "@/lib/custom-orders/token";
import { verifyApprovedProofBinding } from "@/lib/custom-orders/workflow";
import type { DesignRequestStatus } from "@/lib/custom-orders/status";
import type { EventRow, ProofRow } from "@/lib/custom-orders/workflow-ports";
import {
  buildMinimalVendorPacket,
  canTransitionJobStatus,
  isFulfillmentAdapterKind,
  isFulfillmentShippingRoute,
  isProductionJobStatus,
  redactVendorPacketForStorage,
  type FulfillmentAdapterKind,
  type FulfillmentShippingRoute,
  type ProductionJobStatus,
} from "./provider";
import { getFulfillmentProvider } from "./podAdapter";
import {
  DISPATCHABLE_ORDER_STATUSES,
  evaluateDispatchGates,
  type DispatchBlockerCode,
} from "./dispatchGates";
import {
  TRACKING_CARRIER_REGEX,
  TRACKING_NUMBER_REGEX,
  clampWebhookOccurredAt,
  type TrackingWebhookPayload,
} from "./trackingWebhook";

const SCHEMA_BACKOFF_MS = 60_000;
let productionJobsMissingUntil = 0;

/**
 * Audit W5-L2: narrow schema-missing detector — only triggers on Prisma `P2021`/`P2022` or a
 * Prisma client generated before migration `0029` (never on unrelated runtime TypeErrors).
 */
export function isProductionJobsSchemaMissing(error: unknown): boolean {
  const client = prisma as unknown as { productionJob?: unknown; productionMaker?: unknown };
  if (typeof client.productionJob !== "object" || typeof client.productionMaker !== "object") {
    return true;
  }
  if (typeof error !== "object" || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return code === "P2021" || code === "P2022";
}

function noteSchemaMissing(): void {
  productionJobsMissingUntil = Date.now() + SCHEMA_BACKOFF_MS;
}

export function resetProductionJobsSchemaBackoffForTests(): void {
  productionJobsMissingUntil = 0;
}

function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

const MAKER_CODE_REGEX = /^[a-z0-9][a-z0-9-]{1,47}$/;
const QC_NOTES_MAX = 500;
const SHIPMENT_UPDATE_STATUSES = [
  "MANUFACTURING",
  "SHIPPED",
  "DELIVERED",
  "EXCEPTION",
  "CANCELLED",
] as const;
type ShipmentUpdateStatus = (typeof SHIPMENT_UPDATE_STATUSES)[number];

const BAD_PAYMENT_STATUSES = new Set(["DISPUTED", "REFUNDED", "PARTIALLY_REFUNDED"]);
const NON_DISPATCHABLE_SYNC_STATUSES = new Set([
  "CANCELLED",
  "REFUNDED",
  "PARTIALLY_REFUNDED",
]);

function isShipmentUpdateStatus(value: unknown): value is ShipmentUpdateStatus {
  return (
    typeof value === "string" &&
    (SHIPMENT_UPDATE_STATUSES as readonly string[]).includes(value)
  );
}

export type ServiceOutcome<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; code: string; blockers?: DispatchBlockerCode[] };

export interface QueueMakerSummary {
  id: string;
  code: string;
  name: string;
  adapterKind: FulfillmentAdapterKind;
  defaultShippingRoute: FulfillmentShippingRoute;
  completedJobsCount: number;
  active: boolean;
}

export interface QueueJobSummary {
  id: string;
  orderId: string;
  orderNumber: string;
  orderItemId: string | null;
  designRequestId: string | null;
  makerId: string;
  makerName: string;
  makerCode: string;
  adapterKind: FulfillmentAdapterKind;
  shippingRoute: FulfillmentShippingRoute;
  vendorReference: string | null;
  idempotencyKey: string;
  approvedFileSha256: string | null;
  status: ProductionJobStatus;
  trackingCarrier: string | null;
  trackingNumber: string | null;
  qcNotes: string | null;
  hasActiveReplacement: boolean;
  dispatchedAt: Date | null;
  shippedAt: Date | null;
  deliveredAt: Date | null;
  createdAt: Date;
}

export interface DispatchableOrderSummary {
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  hasShippingAddress: boolean;
  isCustomOrder: boolean;
  designRequestNumber: string | null;
  itemCount: number;
  activeJobsCount: number;
  items: Array<{
    orderItemId: string;
    label: string;
    size: string | null;
    quantity: number;
    hasActiveJob: boolean;
  }>;
}

export interface FulfillmentQueueData {
  schemaReady: boolean;
  makers: QueueMakerSummary[];
  jobs: QueueJobSummary[];
  orders: DispatchableOrderSummary[];
}

export async function loadFulfillmentQueueData(): Promise<FulfillmentQueueData> {
  if (Date.now() < productionJobsMissingUntil) {
    return { schemaReady: false, makers: [], jobs: [], orders: [] };
  }
  try {
    const [makers, jobs, paidOrders] = await Promise.all([
      prisma.productionMaker.findMany({
        orderBy: [{ active: "desc" }, { name: "asc" }],
      }),
      prisma.productionJob.findMany({
        orderBy: { createdAt: "desc" },
        take: 100,
        include: {
          order: { select: { orderNumber: true } },
          maker: { select: { name: true, code: true } },
        },
      }),
      prisma.order.findMany({
        where: {
          paymentStatus: "SUCCEEDED",
          externalFulfillmentId: null,
          status: { in: [...DISPATCHABLE_ORDER_STATUSES] as Array<"PAID" | "PROCESSING" | "PARTIALLY_FULFILLED"> },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
        include: {
          items: { include: { snapshot: true } },
          designRequest: { select: { id: true, requestNumber: true } },
          productionJobs: {
            where: { status: { notIn: ["CANCELLED", "QC_FAILED"] } },
            select: { id: true, orderItemId: true, status: true },
          },
        },
      }),
    ]);

    // Track active job slots (orderId + orderItemId|custom) so QC_FAILED cards hide Reprint once replaced (W5-L1).
    const activeSlots = new Set<string>();
    for (const j of jobs) {
      if (j.status !== "CANCELLED" && j.status !== "QC_FAILED") {
        activeSlots.add(`${j.orderId}:${j.orderItemId ?? "custom"}`);
      }
    }

    return {
      schemaReady: true,
      makers: makers.map((m) => ({
        id: m.id,
        code: m.code,
        name: m.name,
        adapterKind: isFulfillmentAdapterKind(m.adapterKind) ? m.adapterKind : "LOCAL_SUBCONTRACT",
        defaultShippingRoute: isFulfillmentShippingRoute(m.defaultShippingRoute)
          ? m.defaultShippingRoute
          : "VIA_THIBUT",
        completedJobsCount: m.completedJobsCount,
        active: m.active,
      })),
      jobs: jobs.map((j) => ({
        id: j.id,
        orderId: j.orderId,
        orderNumber: j.order.orderNumber,
        orderItemId: j.orderItemId,
        designRequestId: j.designRequestId,
        makerId: j.makerId,
        makerName: j.maker.name,
        makerCode: j.maker.code,
        adapterKind: isFulfillmentAdapterKind(j.adapterKind) ? j.adapterKind : "LOCAL_SUBCONTRACT",
        shippingRoute: isFulfillmentShippingRoute(j.shippingRoute)
          ? j.shippingRoute
          : "VIA_THIBUT",
        vendorReference: j.vendorReference,
        idempotencyKey: j.idempotencyKey,
        approvedFileSha256: j.approvedFileSha256,
        status: isProductionJobStatus(j.status) ? j.status : "PENDING",
        trackingCarrier: j.trackingCarrier,
        trackingNumber: j.trackingNumber,
        qcNotes: j.qcNotes,
        hasActiveReplacement: activeSlots.has(`${j.orderId}:${j.orderItemId ?? "custom"}`),
        dispatchedAt: j.dispatchedAt,
        shippedAt: j.shippedAt,
        deliveredAt: j.deliveredAt,
        createdAt: j.createdAt,
      })),
      orders: paidOrders
        .map((o): DispatchableOrderSummary | null => {
          // Audit W5-H2: filter to physical items only; exclude digital-only orders.
          const physicalItems = o.items.filter(
            (item) => item.catalogVariantId !== null || item.catalogProductId !== null
          );
          if (!o.designRequest && physicalItems.length === 0) return null;
          const activeByItem = new Set(
            o.productionJobs.map((j) => j.orderItemId).filter((id): id is string => Boolean(id))
          );
          return {
            orderId: o.id,
            orderNumber: o.orderNumber,
            orderStatus: o.status,
            paymentStatus: o.paymentStatus,
            fulfillmentStatus: o.fulfillmentStatus,
            hasShippingAddress: hasValidAddressObject(o.shippingAddressJson),
            isCustomOrder: Boolean(o.designRequest),
            designRequestNumber: o.designRequest?.requestNumber ?? null,
            itemCount: physicalItems.length,
            activeJobsCount: o.productionJobs.length,
            items: physicalItems.map((item) => ({
              orderItemId: item.id,
              label: item.snapshot?.productName
                ? `${item.snapshot.designTitle} — ${item.snapshot.productName}`
                : item.snapshot?.designTitle ?? "Catalog item",
              size: item.snapshot?.size ?? null,
              quantity: item.quantity,
              hasActiveJob: activeByItem.has(item.id),
            })),
          };
        })
        .filter((row): row is DispatchableOrderSummary => row !== null),
    };
  } catch (error: unknown) {
    if (isProductionJobsSchemaMissing(error)) {
      noteSchemaMissing();
      return { schemaReady: false, makers: [], jobs: [], orders: [] };
    }
    throw error;
  }
}

export async function saveProductionMaker(input: {
  code: string;
  name: string;
  adapterKind: unknown;
  defaultShippingRoute: unknown;
  active: boolean;
}): Promise<ServiceOutcome<{ makerId: string }>> {
  const code = input.code.trim().toLowerCase();
  const name = input.name.trim();
  if (!MAKER_CODE_REGEX.test(code)) return { ok: false, code: "bad-maker-code" };
  if (name.length < 2 || name.length > 100) return { ok: false, code: "bad-maker-name" };
  if (!isFulfillmentAdapterKind(input.adapterKind)) return { ok: false, code: "bad-adapter" };
  if (!isFulfillmentShippingRoute(input.defaultShippingRoute)) return { ok: false, code: "bad-route" };

  try {
    const saved = await prisma.productionMaker.upsert({
      where: { code },
      update: {
        name,
        adapterKind: input.adapterKind,
        defaultShippingRoute: input.defaultShippingRoute,
        active: input.active,
      },
      create: {
        code,
        name,
        adapterKind: input.adapterKind,
        defaultShippingRoute: input.defaultShippingRoute,
        active: input.active,
      },
      select: { id: true },
    });
    return { ok: true, makerId: saved.id };
  } catch (error: unknown) {
    if (isProductionJobsSchemaMissing(error)) {
      noteSchemaMissing();
      return { ok: false, code: "schema-missing" };
    }
    throw error;
  }
}

function hasValidAddressObject(json: unknown): boolean {
  if (!json || typeof json !== "object" || Array.isArray(json)) return false;
  const rec = json as Record<string, unknown>;
  const nested =
    rec.address && typeof rec.address === "object"
      ? (rec.address as Record<string, unknown>)
      : rec;
  const line1 = nested.line1 ?? nested.street1;
  const city = nested.city;
  return (
    typeof line1 === "string" &&
    line1.trim().length > 0 &&
    typeof city === "string" &&
    city.trim().length > 0
  );
}

class DispatchTxRejection extends Error {
  readonly code: string;
  readonly blockers?: DispatchBlockerCode[];
  constructor(code: string, blockers?: DispatchBlockerCode[]) {
    super(code);
    this.code = code;
    this.blockers = blockers;
  }
}

/**
 * Evaluates all pre-dispatch gates INSIDE `prisma.$transaction` under an `Order` lock, reserves
 * the `ProductionJob` row (protected by partial unique indexes, audit W5-C3), then submits via
 * `FulfillmentProvider` (`LocalSubcontractAdapter` or `PodAdapter`) and stores only redacted
 * non-PII `packetSummaryJson` (audit W5-M2).
 */
export async function dispatchOrderToMaker(input: {
  orderId: string;
  orderItemId?: string | null;
  makerId: string;
  requestedShippingRoute: unknown;
  adminId: string;
  reprintOfJobId?: string | null;
}): Promise<
  ServiceOutcome<{
    jobId: string;
    vendorReference: string;
    forcedViaThibut: boolean;
  }>
> {
  if (!isFulfillmentShippingRoute(input.requestedShippingRoute)) {
    return { ok: false, code: "bad-route" };
  }
  const requestedRoute = input.requestedShippingRoute;

  try {
    // Step 1: Atomically lock Order, re-verify ALL gates, and reserve PENDING ProductionJob row.
    const reserved = await prisma.$transaction(async (tx) => {
      const orderLocked = await tx.order.updateMany({
        where: { id: input.orderId, externalFulfillmentId: null },
        data: { id: input.orderId },
      });
      if (orderLocked.count !== 1) throw new DispatchTxRejection("order-not-found");

      const [order, maker] = await Promise.all([
        tx.order.findUnique({
          where: { id: input.orderId },
          include: {
            payments: { select: { status: true } },
            items: {
              include: {
                snapshot: true,
                licenseGrant: { select: { revokedAt: true } },
              },
            },
            designRequest: {
              include: {
                payments: { select: { status: true } },
                proofs: {
                  where: { sentAt: { not: null }, deletedAt: null },
                  orderBy: { version: "desc" },
                },
                events: {
                  where: { type: { in: ["DESIGN_APPROVED", "REOPENED"] } },
                  orderBy: { createdAt: "desc" },
                  take: 4,
                },
              },
            },
          },
        }),
        tx.productionMaker.findUnique({ where: { id: input.makerId } }),
      ]);

      if (!order || order.externalFulfillmentId) throw new DispatchTxRejection("order-not-found");
      if (!maker || !isFulfillmentAdapterKind(maker.adapterKind)) {
        throw new DispatchTxRejection("maker-not-found");
      }

      const selectedItem = input.orderItemId
        ? order.items.find((i) => i.id === input.orderItemId) ?? null
        : null;
      if (input.orderItemId && !selectedItem) {
        throw new DispatchTxRejection("item-not-found");
      }
      if (!order.designRequest && order.items.length > 0 && !selectedItem) {
        throw new DispatchTxRejection("item-required");
      }

      // Audit W5-H2: reject digital-only OrderItems and empty non-custom orders.
      const isPhysicalItem = order.designRequest
        ? true
        : Boolean(
            selectedItem &&
              (selectedItem.catalogVariantId !== null || selectedItem.catalogProductId !== null)
          );

      // Audit W5-H2: check BOTH Order.payments and DesignRequest.payments for DISPUTED/REFUNDED!
      const hasDisputedOrRefundedPayment =
        order.payments.some((p) => BAD_PAYMENT_STATUSES.has(p.status)) ||
        Boolean(order.designRequest?.payments.some((p) => BAD_PAYMENT_STATUSES.has(p.status)));

      // Check artist rights & license revocation for catalog items.
      let isArtistOwned = false;
      let artistRightsValid = true;
      let licenseRevoked = false;
      if (selectedItem) {
        licenseRevoked = Boolean(selectedItem.licenseGrant?.revokedAt);
        const creator = await tx.creatorProfile.findUnique({
          where: { id: selectedItem.creatorId },
          select: { id: true, slug: true, status: true },
        });
        if (isArtistOwnedCreatorSlug(creator?.slug)) {
          isArtistOwned = true;
          let withdrawn = false;
          try {
            const withdrawal = await tx.artistConfirmationWithdrawal.findUnique({
              where: { creatorId: selectedItem.creatorId },
              select: { creatorId: true },
            });
            withdrawn = Boolean(withdrawal);
          } catch (err: unknown) {
            const code = typeof err === "object" && err !== null ? (err as { code?: unknown }).code : null;
            if (code !== "P2021" && code !== "P2022") withdrawn = true;
          }
          artistRightsValid = Boolean(creator && creator.status === "ACTIVE" && !withdrawn);
        }
      }

      // Check proof sha256 binding + custom request standing (W5-H2).
      const requiresApprovedProof = Boolean(order.designRequest);
      let customRequestReady = true;
      let approvedProofBindingOk = false;
      let approvedFileSha256: string | null = null;
      if (order.designRequest) {
        customRequestReady =
          order.designRequest.heldAt === null &&
          (order.designRequest.status === "PAID" || order.designRequest.status === "IN_PRODUCTION");
        const normalizedProofs: ProofRow[] = order.designRequest.proofs.map((p) => ({
          id: p.id,
          version: p.version,
          side: p.side === "back" ? "back" : "front",
          objectKey: p.objectKey,
          mimeType: p.mimeType,
          sha256: p.sha256,
          sentAt: p.sentAt,
          deletedAt: p.deletedAt,
          createdAt: p.createdAt,
        }));
        const binding = verifyApprovedProofBinding({
          status: order.designRequest.status as DesignRequestStatus,
          approvedProofId: order.designRequest.approvedProofId,
          proofs: normalizedProofs,
          events: order.designRequest.events as EventRow[],
        });
        if (binding.ok) {
          const sidesOk =
            order.designRequest.sides !== "double" ||
            (() => {
              const set = new Set(
                normalizedProofs.filter((p) => p.version === binding.proofVersion).map((p) => p.side)
              );
              return set.has("front") && set.has("back");
            })();
          approvedProofBindingOk = sidesOk;
          approvedFileSha256 = binding.fingerprint;
        }
      }

      const gate = evaluateDispatchGates({
        orderStatus: order.status,
        paymentStatus: order.paymentStatus,
        hasDisputedOrRefundedPayment,
        isPhysicalItem,
        customRequestReady,
        hasShippingAddress: hasValidAddressObject(order.shippingAddressJson),
        isArtistOwned,
        artistRightsValid,
        licenseRevoked,
        requiresApprovedProof,
        approvedProofBindingOk,
        approvedFileSha256,
        makerActive: maker.active,
        makerAdapterKind: maker.adapterKind,
        requestedAdapterKind: maker.adapterKind,
        makerCompletedJobsCount: maker.completedJobsCount,
        requestedShippingRoute: requestedRoute,
      });

      if (!gate.ok) {
        throw new DispatchTxRejection("gates-blocked", gate.blockers);
      }

      // Audit W5-C3: strictly enforce at most ONE active job per (orderId, orderItemId|custom).
      const targetOrderItemId = selectedItem ? selectedItem.id : null;
      const existingActive = await tx.productionJob.findFirst({
        where: {
          orderId: order.id,
          orderItemId: targetOrderItemId,
          status: { notIn: ["CANCELLED", "QC_FAILED"] },
        },
        select: { id: true },
      });
      if (existingActive) {
        throw new DispatchTxRejection("active-job-exists");
      }

      // Validate reprintOfJobId belongs to the exact same (orderId, orderItemId) and is QC_FAILED/CANCELLED.
      if (input.reprintOfJobId) {
        const failedSource = await tx.productionJob.findFirst({
          where: {
            id: input.reprintOfJobId,
            orderId: order.id,
            orderItemId: targetOrderItemId,
            status: { in: ["QC_FAILED", "CANCELLED"] },
          },
          select: { id: true },
        });
        if (!failedSource) {
          throw new DispatchTxRejection("reprint-source-invalid");
        }
      }

      const priorCount = await tx.productionJob.count({
        where: { orderId: order.id, orderItemId: targetOrderItemId },
      });
      const targetKey = targetOrderItemId ?? "custom";
      const idempotencyKey = `job:${order.id}:${targetKey}:r${priorCount + 1}`;

      const packet = buildMinimalVendorPacket({
        idempotencyKey,
        orderNumber: order.orderNumber,
        makerCode: maker.code,
        adapterKind: maker.adapterKind,
        shippingRoute: gate.shippingRoute,
        productLabel: selectedItem?.snapshot?.productName
          ? `${selectedItem.snapshot.designTitle} — ${selectedItem.snapshot.productName}`
          : order.designRequest
            ? `Custom Design ${order.designRequest.requestNumber}`
            : "Thi Bút Keepsake",
        sizeLabel: selectedItem?.snapshot?.size ?? null,
        sides: order.designRequest?.sides ?? "single",
        quantity: selectedItem?.quantity ?? 1,
        approvedFileSha256,
        rawShippingAddress:
          order.shippingAddressJson && typeof order.shippingAddressJson === "object"
            ? (order.shippingAddressJson as Record<string, unknown>)
            : null,
      });

      // Audit W5-M2: store ONLY redacted non-PII summary in packetSummaryJson.
      const redactedSummary = redactVendorPacketForStorage(packet);

      const job = await tx.productionJob.create({
        data: {
          orderId: order.id,
          orderItemId: targetOrderItemId,
          designRequestId: order.designRequest ? order.designRequest.id : null,
          makerId: maker.id,
          adapterKind: maker.adapterKind,
          shippingRoute: gate.shippingRoute,
          idempotencyKey,
          approvedFileSha256,
          packetSummaryJson: toJson(redactedSummary),
          status: "PENDING",
          dispatchedBy: input.adminId,
        },
        select: { id: true },
      });

      return {
        jobId: job.id,
        orderId: order.id,
        designRequestId: order.designRequest ? order.designRequest.id : null,
        makerCode: maker.code,
        adapterKind: maker.adapterKind,
        shippingRoute: gate.shippingRoute,
        forcedViaThibut: gate.forcedViaThibut,
        packet,
      };
    });

    // Step 2: Submit reserved job through FulfillmentProvider (outside tx to avoid holding DB locks).
    const provider = getFulfillmentProvider(reserved.adapterKind);
    let submitted: Awaited<ReturnType<typeof provider.submitProductionJob>>;
    try {
      submitted = await provider.submitProductionJob(reserved.packet);
    } catch (adapterErr: unknown) {
      await prisma.productionJob
        .update({
          where: { id: reserved.jobId },
          data: { status: "EXCEPTION" },
        })
        .catch(() => undefined);
      throw adapterErr;
    }

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.productionJob.updateMany({
        where: { id: reserved.jobId, status: "PENDING" },
        data: {
          vendorReference: submitted.vendorReference,
          status: submitted.initialStatus,
          dispatchedAt: now,
        },
      });

      await tx.productionJobEvent.create({
        data: {
          jobId: reserved.jobId,
          actor: "ADMIN",
          type: input.reprintOfJobId ? "JOB_REPRINT_DISPATCHED" : "JOB_DISPATCHED",
          detail: {
            makerCode: reserved.makerCode,
            adapterKind: reserved.adapterKind,
            shippingRoute: reserved.shippingRoute,
            forcedViaThibut: reserved.forcedViaThibut,
            vendorReference: submitted.vendorReference,
            ...(input.reprintOfJobId ? { reprintOfJobId: input.reprintOfJobId } : {}),
          },
        },
      });

      // Audit W5-H2: guard Order update with paymentStatus=SUCCEEDED & dispatchable status.
      await tx.order.updateMany({
        where: {
          id: reserved.orderId,
          paymentStatus: "SUCCEEDED",
          status: { in: [...DISPATCHABLE_ORDER_STATUSES] as Array<"PAID" | "PROCESSING" | "PARTIALLY_FULFILLED"> },
          fulfillmentStatus: { in: ["PENDING", "FAILED"] },
        },
        data: { fulfillmentStatus: "IN_PRODUCTION" },
      });
      if (reserved.designRequestId) {
        await tx.designRequest.updateMany({
          where: { id: reserved.designRequestId, status: "PAID" },
          data: { status: "IN_PRODUCTION" },
        });
      }
    });

    return {
      ok: true,
      jobId: reserved.jobId,
      vendorReference: submitted.vendorReference,
      forcedViaThibut: reserved.forcedViaThibut,
    };
  } catch (error: unknown) {
    if (error instanceof DispatchTxRejection) {
      return {
        ok: false,
        code: error.code,
        ...(error.blockers ? { blockers: error.blockers } : {}),
      };
    }
    if (isPrismaUniqueConstraintError(error)) {
      return { ok: false, code: "active-job-exists" };
    }
    if (isProductionJobsSchemaMissing(error)) {
      noteSchemaMissing();
      return { ok: false, code: "schema-missing" };
    }
    throw error;
  }
}

/** Records physical QC outcome (`QC_PASSED` or `QC_FAILED`) for a ProductionJob. */
export async function recordJobQcOutcome(input: {
  jobId: string;
  outcome: "QC_PASSED" | "QC_FAILED";
  notes: string;
  adminId: string;
}): Promise<ServiceOutcome> {
  const cleanNotes = input.notes.trim().slice(0, QC_NOTES_MAX);
  try {
    return await prisma.$transaction(async (tx) => {
      const job = await tx.productionJob.findUnique({
        where: { id: input.jobId },
        select: { id: true, status: true, shippingRoute: true },
      });
      if (!job || !isProductionJobStatus(job.status)) return { ok: false, code: "job-not-found" };
      const route: FulfillmentShippingRoute = isFulfillmentShippingRoute(job.shippingRoute)
        ? job.shippingRoute
        : "VIA_THIBUT";
      if (!canTransitionJobStatus(job.status, input.outcome, "ADMIN", route)) {
        return { ok: false, code: "invalid-transition" };
      }

      const updated = await tx.productionJob.updateMany({
        where: { id: job.id, status: job.status },
        data: {
          status: input.outcome,
          ...(cleanNotes ? { qcNotes: cleanNotes } : {}),
        },
      });
      if (updated.count !== 1) return { ok: false, code: "invalid-transition" };

      await tx.productionJobEvent.create({
        data: {
          jobId: job.id,
          actor: "ADMIN",
          type: input.outcome,
          detail: { adminId: input.adminId, hasNotes: cleanNotes.length > 0 },
        },
      });
      return { ok: true };
    });
  } catch (error: unknown) {
    if (isProductionJobsSchemaMissing(error)) {
      noteSchemaMissing();
      return { ok: false, code: "schema-missing" };
    }
    throw error;
  }
}

/**
 * Audit W5-C1 + W5-H3: Split-shipment Order & DesignRequest sync.
 *  - NEVER overwrites REFUNDED / PARTIALLY_REFUNDED / CANCELLED / non-SUCCEEDED Orders!
 *  - For catalog orders, requires EVERY physical OrderItem to have a matching active job in
 *    DELIVERED (or SHIPPED/DELIVERED) before marking the whole Order DELIVERED/COMPLETED (or
 *    SHIPPED). Partial progress keeps `fulfillmentStatus: "IN_PRODUCTION"` and moves
 *    `PAID`/`PROCESSING` -> `PARTIALLY_FULFILLED`.
 *  - On custom-order DELIVERED, sets `closedAt` + `linkExpiresAt: linkExpiryAfterClose(now)` so
 *    365-day file retention and post-close link expiry work, and logs `DesignRequestEvent`.
 */
async function syncOrderFulfillmentFromJobsTx(
  tx: Prisma.TransactionClient,
  orderId: string,
  latestCarrier: string | null,
  latestTracking: string | null,
  now: Date
): Promise<void> {
  const order = await tx.order.findUnique({
    where: { id: orderId },
    include: {
      items: { select: { id: true, catalogVariantId: true, catalogProductId: true } },
      designRequest: { select: { id: true, status: true } },
    },
  });
  if (!order) return;
  if (order.paymentStatus !== "SUCCEEDED" || NON_DISPATCHABLE_SYNC_STATUSES.has(order.status)) {
    return;
  }

  const activeJobs = await tx.productionJob.findMany({
    where: {
      orderId,
      status: { notIn: ["CANCELLED", "QC_FAILED"] },
    },
    select: { orderItemId: true, status: true },
  });
  if (activeJobs.length === 0) return;

  const physicalItemIds = order.items
    .filter((i) => i.catalogVariantId !== null || i.catalogProductId !== null)
    .map((i) => i.id);

  let allDelivered = false;
  let allShippedOrDelivered = false;
  let someShippedOrDelivered = false;

  if (order.designRequest || physicalItemIds.length === 0) {
    allDelivered = activeJobs.every((j) => j.status === "DELIVERED");
    allShippedOrDelivered = activeJobs.every(
      (j) => j.status === "SHIPPED" || j.status === "DELIVERED"
    );
    someShippedOrDelivered = activeJobs.some(
      (j) => j.status === "SHIPPED" || j.status === "DELIVERED"
    );
  } else {
    const statusByItem = new Map<string, string>();
    for (const j of activeJobs) {
      if (j.orderItemId) statusByItem.set(j.orderItemId, j.status);
    }
    allDelivered = physicalItemIds.every((id) => statusByItem.get(id) === "DELIVERED");
    allShippedOrDelivered = physicalItemIds.every((id) => {
      const s = statusByItem.get(id);
      return s === "SHIPPED" || s === "DELIVERED";
    });
    someShippedOrDelivered = physicalItemIds.some((id) => {
      const s = statusByItem.get(id);
      return s === "SHIPPED" || s === "DELIVERED";
    });
  }

  if (allDelivered) {
    await tx.order.updateMany({
      where: {
        id: orderId,
        paymentStatus: "SUCCEEDED",
        status: { notIn: ["CANCELLED", "REFUNDED", "PARTIALLY_REFUNDED"] },
      },
      data: {
        fulfillmentStatus: "DELIVERED",
        status: "COMPLETED",
        completedAt: now,
        ...(latestCarrier ? { trackingCarrier: latestCarrier } : {}),
        ...(latestTracking ? { trackingNumber: latestTracking } : {}),
      },
    });
    if (order.designRequest) {
      const moved = await tx.designRequest.updateMany({
        where: { id: order.designRequest.id, status: { in: ["IN_PRODUCTION", "SHIPPED"] } },
        data: {
          status: "DELIVERED",
          closedAt: now,
          linkExpiresAt: linkExpiryAfterClose(now),
        },
      });
      if (moved.count === 1) {
        await tx.designRequestEvent.create({
          data: {
            requestId: order.designRequest.id,
            actor: "SYSTEM",
            type: "DELIVERED",
            detail: {
              ...(latestCarrier ? { carrier: latestCarrier } : {}),
              ...(latestTracking ? { trackingNumber: latestTracking } : {}),
            },
          },
        });
      }
    }
  } else if (allShippedOrDelivered) {
    await tx.order.updateMany({
      where: {
        id: orderId,
        paymentStatus: "SUCCEEDED",
        status: { notIn: ["CANCELLED", "REFUNDED", "PARTIALLY_REFUNDED"] },
      },
      data: {
        fulfillmentStatus: "SHIPPED",
        ...(latestCarrier ? { trackingCarrier: latestCarrier } : {}),
        ...(latestTracking ? { trackingNumber: latestTracking } : {}),
      },
    });
    if (order.designRequest) {
      const moved = await tx.designRequest.updateMany({
        where: { id: order.designRequest.id, status: "IN_PRODUCTION" },
        data: { status: "SHIPPED" },
      });
      if (moved.count === 1) {
        await tx.designRequestEvent.create({
          data: {
            requestId: order.designRequest.id,
            actor: "SYSTEM",
            type: "SHIPPED",
            detail: {
              ...(latestCarrier ? { carrier: latestCarrier } : {}),
              ...(latestTracking ? { trackingNumber: latestTracking } : {}),
            },
          },
        });
      }
    }
  } else if (someShippedOrDelivered) {
    await tx.order.updateMany({
      where: {
        id: orderId,
        paymentStatus: "SUCCEEDED",
        status: { in: ["PAID", "PROCESSING"] },
      },
      data: {
        status: "PARTIALLY_FULFILLED",
        fulfillmentStatus: "IN_PRODUCTION",
      },
    });
  }
}

/**
 * Updates shipment status (`MANUFACTURING`, `SHIPPED`, `DELIVERED`, `EXCEPTION`, `CANCELLED`)
 * & tracking from Admin (audit W5-M4: never accepts QC_PASSED/QC_FAILED; enforces W5-C2 route
 * rules & W5-M3 strict carrier/tracking regex).
 */
export async function recordJobShipmentUpdate(input: {
  jobId: string;
  nextStatus: unknown;
  trackingCarrier: string;
  trackingNumber: string;
  adminId: string;
}): Promise<ServiceOutcome> {
  if (!isShipmentUpdateStatus(input.nextStatus)) return { ok: false, code: "bad-status" };
  const nextStatus = input.nextStatus;
  const rawCarrier = input.trackingCarrier.trim();
  const rawTracking = input.trackingNumber.trim();
  if (rawCarrier && !TRACKING_CARRIER_REGEX.test(rawCarrier)) {
    return { ok: false, code: "bad-carrier" };
  }
  if (rawTracking && !TRACKING_NUMBER_REGEX.test(rawTracking)) {
    return { ok: false, code: "bad-tracking" };
  }
  const carrier = rawCarrier || null;
  const tracking = rawTracking || null;

  try {
    return await prisma.$transaction(async (tx) => {
      const job = await tx.productionJob.findUnique({
        where: { id: input.jobId },
        select: { id: true, orderId: true, makerId: true, status: true, shippingRoute: true },
      });
      if (!job || !isProductionJobStatus(job.status)) return { ok: false, code: "job-not-found" };
      const route: FulfillmentShippingRoute = isFulfillmentShippingRoute(job.shippingRoute)
        ? job.shippingRoute
        : "VIA_THIBUT";
      if (!canTransitionJobStatus(job.status, nextStatus, "ADMIN", route)) {
        return { ok: false, code: "invalid-transition" };
      }

      const now = new Date();
      const updated = await tx.productionJob.updateMany({
        where: { id: job.id, status: job.status },
        data: {
          status: nextStatus,
          ...(carrier ? { trackingCarrier: carrier } : {}),
          ...(tracking ? { trackingNumber: tracking } : {}),
          ...(nextStatus === "SHIPPED" ? { shippedAt: now } : {}),
          ...(nextStatus === "DELIVERED" ? { deliveredAt: now } : {}),
        },
      });
      if (updated.count !== 1) return { ok: false, code: "invalid-transition" };

      // Audit W5-C2: only increment completedJobsCount on legitimate SHIPPED -> DELIVERED.
      if (job.status === "SHIPPED" && nextStatus === "DELIVERED") {
        await tx.productionMaker.update({
          where: { id: job.makerId },
          data: { completedJobsCount: { increment: 1 } },
        });
      }

      await tx.productionJobEvent.create({
        data: {
          jobId: job.id,
          actor: "ADMIN",
          type: `STATUS_${nextStatus}`,
          detail: {
            adminId: input.adminId,
            from: job.status,
            to: nextStatus,
            ...(carrier ? { carrier } : {}),
            ...(tracking ? { trackingNumber: tracking } : {}),
          },
        },
      });

      await syncOrderFulfillmentFromJobsTx(tx, job.orderId, carrier, tracking, now);
      return { ok: true };
    });
  } catch (error: unknown) {
    if (isProductionJobsSchemaMissing(error)) {
      noteSchemaMissing();
      return { ok: false, code: "schema-missing" };
    }
    throw error;
  }
}

/**
 * Idempotently processes a verified fulfillment tracking webhook event (`POST /api/webhooks/fulfillment`),
 * acquiring a race-free `WebhookEvent` lease (`provider: "FULFILLMENT"`), enforcing
 * `canTransitionJobStatus(from, to, "WEBHOOK", shippingRoute)` (audit W5-C2), logging
 * `WEBHOOK_IGNORED` on rejected transitions (audit W5-M3), clamping `occurredAt` within ±30d,
 * and syncing `Order.fulfillmentStatus` safely across split shipments (audit W5-C1, W5-H3).
 */
export async function processFulfillmentTrackingWebhook(
  payload: TrackingWebhookPayload
): Promise<{ httpStatus: number; body: Record<string, unknown> }> {
  const lease = await claimWebhookEventLease({
    provider: "FULFILLMENT",
    externalEventId: payload.eventId,
    eventType: `fulfillment.${payload.status.toLowerCase()}`,
    payloadJson: toJson(payload),
  });

  if (lease.outcome === "ALREADY_PROCESSED") {
    return { httpStatus: 200, body: { received: true, duplicate: true } };
  }
  if (lease.outcome === "IN_PROGRESS") {
    return { httpStatus: 409, body: { received: true, inProgress: true } };
  }

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const job = await tx.productionJob.findUnique({
        where: { vendorReference: payload.vendorReference },
        select: { id: true, orderId: true, makerId: true, status: true, shippingRoute: true },
      });

      if (!job || !isProductionJobStatus(job.status)) {
        await tx.webhookEvent.update({
          where: {
            provider_externalEventId: {
              provider: "FULFILLMENT",
              externalEventId: payload.eventId,
            },
          },
          data: { status: "IGNORED", processedAt: new Date() },
        });
        return { matched: false, applied: false };
      }

      const route: FulfillmentShippingRoute = isFulfillmentShippingRoute(job.shippingRoute)
        ? job.shippingRoute
        : "VIA_THIBUT";
      const carrier = payload.trackingCarrier?.trim() || null;
      const tracking = payload.trackingNumber?.trim() || null;
      let applied = false;

      if (canTransitionJobStatus(job.status, payload.status, "WEBHOOK", route)) {
        const now = clampWebhookOccurredAt(payload.occurredAt, new Date());
        const moved = await tx.productionJob.updateMany({
          where: { id: job.id, status: job.status },
          data: {
            status: payload.status,
            ...(carrier ? { trackingCarrier: carrier } : {}),
            ...(tracking ? { trackingNumber: tracking } : {}),
            ...(payload.status === "SHIPPED" ? { shippedAt: now } : {}),
            ...(payload.status === "DELIVERED" ? { deliveredAt: now } : {}),
          },
        });
        if (moved.count === 1) {
          applied = true;
          if (job.status === "SHIPPED" && payload.status === "DELIVERED") {
            await tx.productionMaker.update({
              where: { id: job.makerId },
              data: { completedJobsCount: { increment: 1 } },
            });
          }
          await tx.productionJobEvent.create({
            data: {
              jobId: job.id,
              actor: "WEBHOOK",
              type: `WEBHOOK_${payload.status}`,
              detail: {
                eventId: payload.eventId,
                from: job.status,
                to: payload.status,
                ...(carrier ? { carrier } : {}),
                ...(tracking ? { trackingNumber: tracking } : {}),
              },
            },
          });
          await syncOrderFulfillmentFromJobsTx(tx, job.orderId, carrier, tracking, now);
        }
      } else {
        // Audit W5-M3: never silently drop a rejected webhook transition; record WEBHOOK_IGNORED.
        await tx.productionJobEvent.create({
          data: {
            jobId: job.id,
            actor: "WEBHOOK",
            type: "WEBHOOK_IGNORED",
            detail: {
              eventId: payload.eventId,
              from: job.status,
              requested: payload.status,
              shippingRoute: route,
            },
          },
        });
      }

      await tx.webhookEvent.update({
        where: {
          provider_externalEventId: {
            provider: "FULFILLMENT",
            externalEventId: payload.eventId,
          },
        },
        data: { status: "PROCESSED", processedAt: new Date() },
      });
      return { matched: true, applied };
    });

    return { httpStatus: 200, body: { received: true, ...outcome } };
  } catch (error: unknown) {
    await prisma.webhookEvent
      .update({
        where: {
          provider_externalEventId: {
            provider: "FULFILLMENT",
            externalEventId: payload.eventId,
          },
        },
        data: { status: "FAILED" },
      })
      .catch(() => undefined);
    throw error;
  }
}
