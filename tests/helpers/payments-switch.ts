/**
 * A stand-in for the stored online payments switch (src/lib/payments/payment-settings.ts), so
 * a suite says which position it runs under and needs no database for it.
 */
import type { PaymentsMode, WebhookSkipReason } from "../../src/lib/payments/online-payments";
import type { PaymentSettingsStore, SkippedWebhook } from "../../src/lib/payments/payment-settings";

export interface PaymentsSwitchStandIn extends PaymentSettingsStore {
  mode: PaymentsMode;
  /** False plays a database where migration 0018 has not run. */
  stored: boolean;
  reads: number;
  skipped: (SkippedWebhook & { reason: WebhookSkipReason })[];
}

export function paymentsSwitchStandIn(mode: PaymentsMode, stored = true): PaymentsSwitchStandIn {
  const standIn: PaymentsSwitchStandIn = {
    mode,
    stored,
    reads: 0,
    skipped: [],
    async loadMode() {
      standIn.reads += 1;
      return standIn.stored
        ? { mode: standIn.mode, stored: true }
        : { mode: "OFF", stored: false, problem: "not-migrated" };
    },
    async saveMode(next) {
      if (!standIn.stored) return false;
      if (next !== "OFF" && next !== "TEST" && next !== "LIVE") return false;
      standIn.mode = next;
      return true;
    },
    async recordSkippedWebhook(event, reason) {
      if (standIn.skipped.some((item) => item.eventId === event.id)) return;
      standIn.skipped.push({ eventId: event.id, eventType: event.type, livemode: event.livemode, reason, createdAt: new Date() });
    },
    async recentSkippedWebhooks(limit) {
      return standIn.skipped.slice(-limit).reverse();
    },
  };
  return standIn;
}
