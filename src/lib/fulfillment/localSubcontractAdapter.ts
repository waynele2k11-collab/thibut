/**
 * LocalSubcontractAdapter (Wave 5 / TB-M06): fulfills jobs through Thi Bút's vetted local makers.
 * Produces deterministic, idempotent work-order references (`LSC-...`) for manual handoff,
 * studio pickup/QC (`VIA_THIBUT`), or direct shipping (`DIRECT_FROM_MAKER` after first order).
 */
import crypto from "node:crypto";
import type {
  FulfillmentProvider,
  MinimalVendorPacket,
  ProviderCapabilities,
  ProviderEstimate,
  ProviderEstimateInput,
  ProviderJobStatusResult,
  SubmitJobResult,
} from "./provider";

function deterministicRef(prefix: string, idempotencyKey: string): string {
  const digest = crypto.createHash("sha256").update(idempotencyKey, "utf8").digest("hex").slice(0, 12).toUpperCase();
  return `${prefix}-${digest}`;
}

export class LocalSubcontractAdapter implements FulfillmentProvider {
  readonly adapterKind = "LOCAL_SUBCONTRACT" as const;

  getCapabilities(): ProviderCapabilities {
    return {
      adapterKind: "LOCAL_SUBCONTRACT",
      supportsDirectShipping: true,
      supportsViaThibut: true,
      supportsWebhookTracking: true,
      estimatedLeadDaysMin: 3,
      estimatedLeadDaysMax: 7,
    };
  }

  async estimate(input: ProviderEstimateInput): Promise<ProviderEstimate> {
    const extraDays = input.shippingRoute === "VIA_THIBUT" ? 2 : 0;
    const qtyBuffer = input.quantity > 10 ? 2 : 0;
    return {
      estimatedLeadDaysMin: 3 + extraDays,
      estimatedLeadDaysMax: 7 + extraDays + qtyBuffer,
      currency: "USD",
      estimatedCostMinor: null,
    };
  }

  async submitProductionJob(packet: MinimalVendorPacket): Promise<SubmitJobResult> {
    return {
      vendorReference: deterministicRef("LSC", packet.idempotencyKey),
      initialStatus: "ROUTED",
      dispatchedViaApi: false,
    };
  }

  async getJobStatus(vendorReference: string): Promise<ProviderJobStatusResult> {
    return {
      vendorReference,
      status: "ROUTED",
      trackingCarrier: null,
      trackingNumber: null,
    };
  }

  async cancelJob(): Promise<{ cancelled: boolean }> {
    return { cancelled: true };
  }

  async getTracking(): Promise<{ carrier: string | null; trackingNumber: string | null }> {
    return { carrier: null, trackingNumber: null };
  }
}
