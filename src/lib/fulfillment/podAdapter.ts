/**
 * PodAdapter (Wave 5 / TB-M06): fulfills jobs via an out-of-state or volume POD partner behind
 * the exact same `FulfillmentProvider` interface as `LocalSubcontractAdapter`.
 *
 * Defaults safely to auditable manual POD packet dispatch (`POD-...`, `dispatchedViaApi: false`)
 * with zero surprise network calls; an optional transport port can be injected once a live POD
 * partner API is contracted.
 */
import crypto from "node:crypto";
import { LocalSubcontractAdapter } from "./localSubcontractAdapter";
import type {
  FulfillmentAdapterKind,
  FulfillmentProvider,
  MinimalVendorPacket,
  ProviderCapabilities,
  ProviderEstimate,
  ProviderEstimateInput,
  ProviderJobStatusResult,
  SubmitJobResult,
} from "./provider";

export interface PodTransportPort {
  submit(packet: MinimalVendorPacket): Promise<{ vendorReference: string }>;
  cancel?(vendorReference: string): Promise<{ cancelled: boolean }>;
}

function deterministicRef(prefix: string, idempotencyKey: string): string {
  const digest = crypto.createHash("sha256").update(idempotencyKey, "utf8").digest("hex").slice(0, 12).toUpperCase();
  return `${prefix}-${digest}`;
}

export class PodAdapter implements FulfillmentProvider {
  readonly adapterKind = "POD" as const;
  private readonly transport: PodTransportPort | null;

  constructor(transport?: PodTransportPort | null) {
    this.transport = transport ?? null;
  }

  getCapabilities(): ProviderCapabilities {
    return {
      adapterKind: "POD",
      supportsDirectShipping: true,
      supportsViaThibut: true,
      supportsWebhookTracking: true,
      estimatedLeadDaysMin: 4,
      estimatedLeadDaysMax: 10,
    };
  }

  async estimate(input: ProviderEstimateInput): Promise<ProviderEstimate> {
    const extraDays = input.shippingRoute === "VIA_THIBUT" ? 3 : 0;
    return {
      estimatedLeadDaysMin: 4 + extraDays,
      estimatedLeadDaysMax: 10 + extraDays,
      currency: "USD",
      estimatedCostMinor: null,
    };
  }

  async submitProductionJob(packet: MinimalVendorPacket): Promise<SubmitJobResult> {
    if (this.transport) {
      const remote = await this.transport.submit(packet);
      return {
        vendorReference: remote.vendorReference,
        initialStatus: "ACCEPTED",
        dispatchedViaApi: true,
      };
    }
    return {
      vendorReference: deterministicRef("POD", packet.idempotencyKey),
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

  async cancelJob(vendorReference: string): Promise<{ cancelled: boolean }> {
    if (this.transport?.cancel) {
      return this.transport.cancel(vendorReference);
    }
    return { cancelled: true };
  }

  async getTracking(): Promise<{ carrier: string | null; trackingNumber: string | null }> {
    return { carrier: null, trackingNumber: null };
  }
}

const localSubcontractSingleton = new LocalSubcontractAdapter();
const podSingleton = new PodAdapter();

/** Resolves the FulfillmentProvider for a validated adapter kind (fail-closed on unknown). */
export function getFulfillmentProvider(adapterKind: FulfillmentAdapterKind): FulfillmentProvider {
  if (adapterKind === "LOCAL_SUBCONTRACT") return localSubcontractSingleton;
  if (adapterKind === "POD") return podSingleton;
  throw new Error(`Unsupported fulfillment adapter kind: ${String(adapterKind)}`);
}
