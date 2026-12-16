/**
 * A stand-in for the stored online payments switch (src/lib/payments/payment-settings.ts), so
 * a suite says which position it runs under and needs no database for it. Like the real
 * store it keeps one position per environment.
 */
import type { PaymentsEnvironment, PaymentsMode, WebhookSkipReason } from "../../src/lib/payments/online-payments";
import type { PaymentSettingsStore, SkippedWebhook, SwitchChange } from "../../src/lib/payments/payment-settings";

export interface PaymentsSwitchStandIn extends PaymentSettingsStore {
  /** The position of every environment that has none of its own in `modes`. */
  mode: PaymentsMode;
  modes: Partial<Record<PaymentsEnvironment, PaymentsMode>>;
  /** False plays a database where migration 0018 has not run. */
  stored: boolean;
  reads: number;
  changes: (SwitchChange & { environment: PaymentsEnvironment })[];
  skipped: (SkippedWebhook & { reason: WebhookSkipReason; environment: PaymentsEnvironment })[];
}

export function paymentsSwitchStandIn(mode: PaymentsMode, stored = true): PaymentsSwitchStandIn {
  const standIn: PaymentsSwitchStandIn = {
    mode,
    modes: {},
    stored,
    reads: 0,
    changes: [],
    skipped: [],
    async loadMode(environment) {
      standIn.reads += 1;
      return standIn.stored
        ? { mode: standIn.modes[environment] ?? standIn.mode, stored: true }
        : { mode: "OFF", stored: false, problem: "not-migrated" };
    },
    async saveMode(environment, next, adminId) {
      if (!standIn.stored) return false;
      if (next !== "OFF" && next !== "TEST" && next !== "LIVE") return false;
      standIn.changes.push({ environment, fromMode: standIn.modes[environment] ?? standIn.mode, toMode: next, adminId, createdAt: new Date() });
      standIn.modes[environment] = next;
      return true;
    },
    async recentChanges(environment, limit) {
      return standIn.changes.filter((item) => item.environment === environment).slice(-limit).reverse();
    },
    async recordSkippedWebhook(environment, event, reason) {
      if (standIn.skipped.some((item) => item.eventId === event.id && item.environment === environment)) return;
      standIn.skipped.push({ environment, eventId: event.id, eventType: event.type, livemode: event.livemode, reason, createdAt: new Date() });
    },
    async recentSkippedWebhooks(environment, limit) {
      return standIn.skipped.filter((item) => item.environment === environment).slice(-limit).reverse();
    },
  };
  return standIn;
}
