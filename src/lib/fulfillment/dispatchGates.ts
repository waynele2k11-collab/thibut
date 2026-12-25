/**
 * Pre-dispatch gate enforcement for Wave 5 (`TB-M06`). Pure: runs at the service layer (NEVER
 * UI-only) before any `ProductionJob` can be created or submitted to a local maker or POD partner.
 */
import {
  resolveShippingRoute,
  type FulfillmentAdapterKind,
  type FulfillmentShippingRoute,
} from "./provider";

const SHA256_HEX = /^[a-f0-9]{64}$/i;

export type DispatchBlockerCode =
  | "ORDER_NOT_PAID"
  | "ORDER_CLOSED_OR_REFUNDED"
  | "PAYMENT_DISPUTED_OR_REFUNDED"
  | "DIGITAL_ITEM_NOT_PHYSICAL"
  | "CUSTOM_REQUEST_NOT_READY"
  | "ARTIST_RIGHTS_INVALID"
  | "LICENSE_REVOKED"
  | "PROOF_APPROVAL_INVALID"
  | "APPROVED_FILE_SHA256_MISSING"
  | "MAKER_INACTIVE"
  | "MAKER_ADAPTER_MISMATCH"
  | "SHIPPING_ADDRESS_REQUIRED";

export interface DispatchGateInput {
  orderStatus: string;
  paymentStatus: string;
  /** True when any linked Order Payment or DesignRequestPayment is DISPUTED/REFUNDED/PARTIALLY_REFUNDED (W5-H2). */
  hasDisputedOrRefundedPayment?: boolean;
  /** True for custom/personalized physical orders or physical catalog items; false for digital-only downloads (W5-H2). */
  isPhysicalItem?: boolean;
  /** True when a custom/personalized request is not held and is in PAID/IN_PRODUCTION (W5-H2). */
  customRequestReady?: boolean;
  hasShippingAddress: boolean;
  isArtistOwned: boolean;
  artistRightsValid: boolean;
  licenseRevoked: boolean;
  requiresApprovedProof: boolean;
  approvedProofBindingOk: boolean;
  approvedFileSha256: string | null;
  makerActive: boolean;
  makerAdapterKind: FulfillmentAdapterKind;
  requestedAdapterKind: FulfillmentAdapterKind;
  makerCompletedJobsCount: number;
  requestedShippingRoute: FulfillmentShippingRoute;
}

export type DispatchGateDecision =
  | {
      ok: true;
      shippingRoute: FulfillmentShippingRoute;
      forcedViaThibut: boolean;
    }
  | {
      ok: false;
      blockers: DispatchBlockerCode[];
    };

/** Audit W5-H2: Strict allowlist of dispatchable Order statuses (blocks PENDING_PAYMENT, CANCELLED, REFUNDED, PARTIALLY_REFUNDED, COMPLETED). */
export const DISPATCHABLE_ORDER_STATUSES = new Set([
  "PAID",
  "PROCESSING",
  "PARTIALLY_FULFILLED",
]);

/**
 * Evaluates every mandatory pre-dispatch gate (paid, allowlisted order status, zero disputed/
 * refunded payments, physical item, active rights, approved proof sha256, active maker,
 * adapter parity, first-order VIA_THIBUT rule, and address check for direct ship).
 */
export function evaluateDispatchGates(input: DispatchGateInput): DispatchGateDecision {
  const blockers: DispatchBlockerCode[] = [];

  if (input.paymentStatus !== "SUCCEEDED") {
    blockers.push("ORDER_NOT_PAID");
  }
  if (!DISPATCHABLE_ORDER_STATUSES.has(input.orderStatus)) {
    blockers.push("ORDER_CLOSED_OR_REFUNDED");
  }
  if (input.hasDisputedOrRefundedPayment === true) {
    blockers.push("PAYMENT_DISPUTED_OR_REFUNDED");
  }
  if (input.isPhysicalItem === false) {
    blockers.push("DIGITAL_ITEM_NOT_PHYSICAL");
  }
  if (input.isArtistOwned && !input.artistRightsValid) {
    blockers.push("ARTIST_RIGHTS_INVALID");
  }
  if (input.licenseRevoked) {
    blockers.push("LICENSE_REVOKED");
  }
  if (input.requiresApprovedProof) {
    if (input.customRequestReady === false) {
      blockers.push("CUSTOM_REQUEST_NOT_READY");
    }
    if (!input.approvedProofBindingOk) {
      blockers.push("PROOF_APPROVAL_INVALID");
    }
    if (!input.approvedFileSha256 || !SHA256_HEX.test(input.approvedFileSha256.trim())) {
      blockers.push("APPROVED_FILE_SHA256_MISSING");
    }
  }
  if (!input.makerActive) {
    blockers.push("MAKER_INACTIVE");
  }
  if (input.makerAdapterKind !== input.requestedAdapterKind) {
    blockers.push("MAKER_ADAPTER_MISMATCH");
  }

  const routeResolution = resolveShippingRoute({
    makerCompletedJobsCount: input.makerCompletedJobsCount,
    requestedRoute: input.requestedShippingRoute,
  });

  if (routeResolution.shippingRoute === "DIRECT_FROM_MAKER" && !input.hasShippingAddress) {
    blockers.push("SHIPPING_ADDRESS_REQUIRED");
  }

  if (blockers.length > 0) {
    return { ok: false, blockers };
  }

  return {
    ok: true,
    shippingRoute: routeResolution.shippingRoute,
    forcedViaThibut: routeResolution.forcedViaThibut,
  };
}
