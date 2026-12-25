/**
 * Pure FulfillmentProvider contract, state machine, shipping-route rule, and minimal vendor
 * packet builder (Wave 5 / TB-M06). Zero Prisma, Next.js, or network imports.
 *
 * Founder decisions on record (Dec 22, 2026):
 *  - Products are subcontracted to local makers at the start (`LOCAL_SUBCONTRACT`), with POD
 *    (`POD`) supported behind the exact same `FulfillmentProvider` interface for out-of-state
 *    or higher-volume runs.
 *  - Shipping route per job: `VIA_THIBUT` (pick up, inspect, ship; default) or
 *    `DIRECT_FROM_MAKER`. A new maker's first order (`completedJobsCount < 1`) ALWAYS goes
 *    `VIA_THIBUT`.
 */

import crypto from "node:crypto";

export const ADAPTER_KINDS = ["LOCAL_SUBCONTRACT", "POD"] as const;
export type FulfillmentAdapterKind = (typeof ADAPTER_KINDS)[number];

export const SHIPPING_ROUTES = ["VIA_THIBUT", "DIRECT_FROM_MAKER"] as const;
export type FulfillmentShippingRoute = (typeof SHIPPING_ROUTES)[number];

export const PRODUCTION_JOB_STATUSES = [
  "PENDING",
  "ROUTED",
  "ACCEPTED",
  "MANUFACTURING",
  "QC_PASSED",
  "QC_FAILED",
  "SHIPPED",
  "DELIVERED",
  "EXCEPTION",
  "CANCELLED",
] as const;
export type ProductionJobStatus = (typeof PRODUCTION_JOB_STATUSES)[number];

export type JobTransitionActor = "ADMIN" | "WEBHOOK" | "SYSTEM";

export function isFulfillmentAdapterKind(value: unknown): value is FulfillmentAdapterKind {
  return typeof value === "string" && (ADAPTER_KINDS as readonly string[]).includes(value);
}

export function isFulfillmentShippingRoute(value: unknown): value is FulfillmentShippingRoute {
  return typeof value === "string" && (SHIPPING_ROUTES as readonly string[]).includes(value);
}

export function isProductionJobStatus(value: unknown): value is ProductionJobStatus {
  return (
    typeof value === "string" && (PRODUCTION_JOB_STATUSES as readonly string[]).includes(value)
  );
}

/**
 * Founder Dec 22 rule: a new maker's first order (`completedJobsCount < 1`) ALWAYS goes
 * `VIA_THIBUT` so Thi Bút inspects quality before shipping to a customer.
 */
export function resolveShippingRoute(input: {
  makerCompletedJobsCount: number;
  requestedRoute: FulfillmentShippingRoute;
}): { shippingRoute: FulfillmentShippingRoute; forcedViaThibut: boolean } {
  const completed = Number.isInteger(input.makerCompletedJobsCount)
    ? input.makerCompletedJobsCount
    : 0;
  if (completed < 1) {
    return {
      shippingRoute: "VIA_THIBUT",
      forcedViaThibut: input.requestedRoute === "DIRECT_FROM_MAKER",
    };
  }
  return {
    shippingRoute: input.requestedRoute,
    forcedViaThibut: false,
  };
}

const TERMINAL_JOB_STATUSES: readonly ProductionJobStatus[] = ["DELIVERED", "CANCELLED"];

const ALLOWED_TRANSITIONS: Record<ProductionJobStatus, readonly ProductionJobStatus[]> = {
  PENDING: ["ROUTED", "CANCELLED", "EXCEPTION"],
  ROUTED: ["ACCEPTED", "MANUFACTURING", "QC_PASSED", "QC_FAILED", "SHIPPED", "EXCEPTION", "CANCELLED"],
  ACCEPTED: ["MANUFACTURING", "QC_PASSED", "QC_FAILED", "SHIPPED", "EXCEPTION", "CANCELLED"],
  MANUFACTURING: ["QC_PASSED", "QC_FAILED", "SHIPPED", "EXCEPTION", "CANCELLED"],
  QC_PASSED: ["SHIPPED", "EXCEPTION", "CANCELLED"],
  QC_FAILED: ["CANCELLED", "EXCEPTION"],
  SHIPPED: ["DELIVERED", "EXCEPTION"],
  DELIVERED: [],
  EXCEPTION: ["ROUTED", "MANUFACTURING", "QC_PASSED", "QC_FAILED", "SHIPPED", "CANCELLED"],
  CANCELLED: [],
};

const WEBHOOK_DIRECT_TARGETS: readonly ProductionJobStatus[] = [
  "ACCEPTED",
  "MANUFACTURING",
  "SHIPPED",
  "DELIVERED",
  "EXCEPTION",
];

/**
 * Audit W5-C2: When `shippingRoute === "VIA_THIBUT"`, the maker delivers to Thi Bút for physical
 * inspection first — webhooks may NEVER self-mark SHIPPED or DELIVERED, and ADMIN may only move
 * to SHIPPED from QC_PASSED. Also EXCEPTION -> DELIVERED is forbidden (must move via SHIPPED).
 */
const WEBHOOK_VIA_THIBUT_TARGETS: readonly ProductionJobStatus[] = [
  "ACCEPTED",
  "MANUFACTURING",
  "EXCEPTION",
];

/** Pure state-transition validator for ProductionJob status updates (audit W5-C2). */
export function canTransitionJobStatus(
  from: ProductionJobStatus,
  to: ProductionJobStatus,
  actor: JobTransitionActor,
  shippingRoute: FulfillmentShippingRoute = "VIA_THIBUT"
): boolean {
  if (from === to) return false;
  if (TERMINAL_JOB_STATUSES.includes(from)) return false;
  if (actor === "WEBHOOK") {
    const allowed =
      shippingRoute === "VIA_THIBUT" ? WEBHOOK_VIA_THIBUT_TARGETS : WEBHOOK_DIRECT_TARGETS;
    if (!allowed.includes(to)) return false;
  }
  if (shippingRoute === "VIA_THIBUT" && to === "SHIPPED" && from !== "QC_PASSED") {
    return false;
  }
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export interface VendorShippingDestination {
  mode: FulfillmentShippingRoute;
  recipientName?: string | null;
  line1?: string | null;
  line2?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  country?: string | null;
}

/**
 * Data-minimized vendor work-order packet: contains ONLY what the maker needs to produce and
 * ship the item — NEVER buyer email, buyer phone, private `/r/[token]` link, or unapproved
 * source artwork. Recipient address is included ONLY when `shippingRoute === "DIRECT_FROM_MAKER"`.
 */
export interface MinimalVendorPacket {
  idempotencyKey: string;
  orderNumber: string;
  makerCode: string;
  adapterKind: FulfillmentAdapterKind;
  shippingRoute: FulfillmentShippingRoute;
  productLabel: string;
  sizeLabel: string | null;
  sides: string;
  quantity: number;
  approvedFileSha256: string | null;
  destination: VendorShippingDestination;
}

export function buildMinimalVendorPacket(input: {
  idempotencyKey: string;
  orderNumber: string;
  makerCode: string;
  adapterKind: FulfillmentAdapterKind;
  shippingRoute: FulfillmentShippingRoute;
  productLabel: string;
  sizeLabel: string | null;
  sides: string;
  quantity: number;
  approvedFileSha256: string | null;
  rawShippingAddress?: Record<string, unknown> | null;
}): MinimalVendorPacket {
  const destination: VendorShippingDestination =
    input.shippingRoute === "DIRECT_FROM_MAKER"
      ? extractMinimalShippingDestination(input.rawShippingAddress)
      : { mode: "VIA_THIBUT" };

  return {
    idempotencyKey: input.idempotencyKey,
    orderNumber: input.orderNumber,
    makerCode: input.makerCode,
    adapterKind: input.adapterKind,
    shippingRoute: input.shippingRoute,
    productLabel: input.productLabel.trim().slice(0, 120) || "Thi Bút Piece",
    sizeLabel: input.sizeLabel ? input.sizeLabel.trim().slice(0, 80) : null,
    sides: input.sides === "double" ? "double" : "single",
    quantity: Math.max(1, Math.trunc(input.quantity)),
    approvedFileSha256: input.approvedFileSha256 ? input.approvedFileSha256.toLowerCase() : null,
    destination,
  };
}

export interface RedactedVendorPacketSummary {
  idempotencyKey: string;
  orderNumber: string;
  makerCode: string;
  adapterKind: FulfillmentAdapterKind;
  shippingRoute: FulfillmentShippingRoute;
  productLabel: string;
  sizeLabel: string | null;
  sides: string;
  quantity: number;
  approvedFileSha256: string | null;
  destination: {
    mode: FulfillmentShippingRoute;
    state: string | null;
    country: string | null;
    destinationSha256: string | null;
  };
}

/**
 * Redacts recipient name, street lines, city, and postal code before persisting
 * `ProductionJob.packetSummaryJson` (audit W5-M2) so customer postal PII is never duplicated
 * onto an `ON DELETE RESTRICT` production table (`Order.shippingAddressJson` stays authoritative).
 */
export function redactVendorPacketForStorage(
  packet: MinimalVendorPacket
): RedactedVendorPacketSummary {
  const destinationSha256 =
    packet.destination.mode === "DIRECT_FROM_MAKER"
      ? crypto
          .createHash("sha256")
          .update(JSON.stringify(packet.destination), "utf8")
          .digest("hex")
      : null;
  return {
    idempotencyKey: packet.idempotencyKey,
    orderNumber: packet.orderNumber,
    makerCode: packet.makerCode,
    adapterKind: packet.adapterKind,
    shippingRoute: packet.shippingRoute,
    productLabel: packet.productLabel,
    sizeLabel: packet.sizeLabel,
    sides: packet.sides,
    quantity: packet.quantity,
    approvedFileSha256: packet.approvedFileSha256,
    destination: {
      mode: packet.destination.mode,
      state: packet.destination.state ?? null,
      country: packet.destination.country ?? null,
      destinationSha256,
    },
  };
}

function asTrimmedString(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, max) : null;
}

/** Extracts ONLY postal address fields (never email or phone) for DIRECT_FROM_MAKER packets. */
function extractMinimalShippingDestination(
  raw: Record<string, unknown> | null | undefined
): VendorShippingDestination {
  if (!raw || typeof raw !== "object") {
    return { mode: "DIRECT_FROM_MAKER" };
  }
  const nestedAddress =
    raw.address && typeof raw.address === "object"
      ? (raw.address as Record<string, unknown>)
      : raw;

  return {
    mode: "DIRECT_FROM_MAKER",
    recipientName: asTrimmedString(raw.name ?? raw.recipientName, 120),
    line1: asTrimmedString(nestedAddress.line1 ?? nestedAddress.street1, 160),
    line2: asTrimmedString(nestedAddress.line2 ?? nestedAddress.street2, 160),
    city: asTrimmedString(nestedAddress.city, 80),
    state: asTrimmedString(nestedAddress.state ?? nestedAddress.province, 40),
    postalCode: asTrimmedString(nestedAddress.postal_code ?? nestedAddress.postalCode ?? nestedAddress.zip, 24),
    country: asTrimmedString(nestedAddress.country, 8),
  };
}

export interface ProviderCapabilities {
  adapterKind: FulfillmentAdapterKind;
  supportsDirectShipping: boolean;
  supportsViaThibut: boolean;
  supportsWebhookTracking: boolean;
  estimatedLeadDaysMin: number;
  estimatedLeadDaysMax: number;
}

export interface ProviderEstimateInput {
  quantity: number;
  shippingRoute: FulfillmentShippingRoute;
}

export interface ProviderEstimate {
  estimatedLeadDaysMin: number;
  estimatedLeadDaysMax: number;
  currency: "USD";
  estimatedCostMinor: bigint | null;
}

export interface SubmitJobResult {
  vendorReference: string;
  initialStatus: "ROUTED" | "ACCEPTED";
  dispatchedViaApi: boolean;
}

export interface ProviderJobStatusResult {
  vendorReference: string;
  status: ProductionJobStatus;
  trackingCarrier: string | null;
  trackingNumber: string | null;
}

/**
 * Unified FulfillmentProvider interface implemented by both `LocalSubcontractAdapter` and
 * `PodAdapter` (Wave 5 / TB-M06).
 */
export interface FulfillmentProvider {
  readonly adapterKind: FulfillmentAdapterKind;
  getCapabilities(): ProviderCapabilities;
  estimate(input: ProviderEstimateInput): Promise<ProviderEstimate>;
  submitProductionJob(packet: MinimalVendorPacket): Promise<SubmitJobResult>;
  getJobStatus(vendorReference: string): Promise<ProviderJobStatusResult>;
  cancelJob(vendorReference: string): Promise<{ cancelled: boolean }>;
  getTracking(vendorReference: string): Promise<{ carrier: string | null; trackingNumber: string | null }>;
}
