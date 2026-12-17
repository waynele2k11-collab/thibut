import "server-only";
/**
 * The one question every payment path asks on the server: are online payments open right
 * now? Reads the stored switch and the kind of Stripe key loaded here, and decides with
 * online-payments.ts. Nothing here reads, logs or returns the key itself.
 */
import prisma from "@/lib/prisma";
import {
  decidePayments,
  isLiveSite,
  paymentsEnvironment,
  stripeKeyKind,
  webhookVerdict,
  type PaymentsDecision,
  type PaymentsEnvironment,
  type PaymentsMode,
  type StripeKeyKind,
} from "./online-payments";
import { paymentSettingsStore, type PaymentSettingsStore, type PaymentsDb, type PaymentsModeRead } from "./payment-settings";

let storeOverride: PaymentSettingsStore | null = null;
let realStore: PaymentSettingsStore | null = null;

export function paymentsStore(): PaymentSettingsStore {
  if (storeOverride) return storeOverride;
  realStore ??= paymentSettingsStore(
    () => prisma as unknown as PaymentsDb,
    (line) => console.error(line)
  );
  return realStore;
}

/** Tests only: stand in for the stored switch (null restores the database). Refused on a live build. */
export function setPaymentSettingsStoreForTests(store: PaymentSettingsStore | null): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error("setPaymentSettingsStoreForTests is not available in production");
  }
  storeOverride = store;
}

export interface PaymentsState {
  /** Which environment's switch this is: each has its own stored position. */
  environment: PaymentsEnvironment;
  decision: PaymentsDecision;
  mode: PaymentsMode;
  read: PaymentsModeRead;
  keyKind: StripeKeyKind;
  liveSite: boolean;
}

let warnedLiveKeyOffSite = false;

export async function paymentsState(env: Record<string, string | undefined> = process.env): Promise<PaymentsState> {
  const keyKind = stripeKeyKind(env.STRIPE_SECRET_KEY);
  const liveSite = isLiveSite(env);
  const environment = paymentsEnvironment(env);
  const read = await paymentsStore().loadMode(environment);
  const decision = decidePayments({ mode: read.mode, keyKind, liveSite });
  if (!decision.open && decision.reason === "live-key-off-site" && !warnedLiveKeyOffSite) {
    warnedLiveKeyOffSite = true;
    console.error("[Payments] A live Stripe key is loaded on a development machine. Use test keys here. Checkout is refused.");
  }
  return { environment, decision, mode: read.mode, read, keyKind, liveSite };
}

/** For pages: true when a visitor can pay online right now. Never throws. */
export async function onlinePaymentsOpen(): Promise<boolean> {
  try {
    return (await paymentsState()).decision.open;
  } catch {
    return false;
  }
}

/**
 * What to do with a signed message from Stripe (the rule is in online-payments.ts). The
 * switch is not read: it never decides whether a payment that happened is recorded.
 */
export function stripeMessageVerdict(livemode: boolean, env: Record<string, string | undefined> = process.env) {
  return webhookVerdict({ keyKind: stripeKeyKind(env.STRIPE_SECRET_KEY), liveSite: isLiveSite(env), livemode });
}
