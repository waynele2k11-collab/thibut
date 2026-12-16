/**
 * The online payments switch (security audit of 15 Dec 2026, finding SEC-M4). Pure: the three
 * positions, what kind of Stripe key is loaded, and the one decision every payment path asks
 * for. No I/O; the stored position comes from payment-settings.ts and the key from the
 * environment, both read on the server only.
 *
 * Off is the default and the answer whenever anything is unclear: no row, no table, a read
 * that failed, an unknown value.
 */
export const PAYMENTS_MODES = ["OFF", "TEST", "LIVE"] as const;
export type PaymentsMode = (typeof PAYMENTS_MODES)[number];

export const PAYMENTS_MODE_LABELS: Record<PaymentsMode, string> = {
  OFF: "Off",
  TEST: "Test",
  LIVE: "Live",
};

export function paymentsModeOrOff(value: unknown): PaymentsMode {
  return (PAYMENTS_MODES as readonly unknown[]).includes(value) ? (value as PaymentsMode) : "OFF";
}

/** What kind of Stripe secret key is loaded. Decided from its first letters; never shown. */
export type StripeKeyKind = "none" | "test" | "live" | "unknown";

export function stripeKeyKind(raw: string | undefined | null): StripeKeyKind {
  const key = raw?.trim() ?? "";
  if (!key || key === "sk_test_placeholder") return "none";
  if (/^(sk|rk)_test_/.test(key)) return "test";
  if (/^(sk|rk)_live_/.test(key)) return "live";
  return "unknown";
}

export const STRIPE_KEY_KIND_LABELS: Record<StripeKeyKind, string> = {
  none: "None",
  test: "Test key",
  live: "Live key",
  unknown: "Not recognised",
};

/**
 * True only on the live site: Vercel's production deployment. A preview deployment, a local
 * build and the development server are not, whatever NODE_ENV says. Live keys work nowhere
 * else. (If the shop ever moves off Vercel, this is the line to change.)
 */
export function isLiveSite(env: Record<string, string | undefined> = process.env): boolean {
  return env.VERCEL_ENV === "production";
}

export type PaymentsClosedReason =
  /** The switch is Off (or could not be read). */
  | "off"
  /** No Stripe key is loaded. */
  | "no-key"
  /** The key is neither a test key nor a live key. */
  | "unknown-key"
  /** Test is on with a live key, or Live is on with a test key. */
  | "key-mismatch"
  /** A live key is loaded somewhere that is not the live site. Refused whatever the switch says. */
  | "live-key-off-site";

export type PaymentsDecision =
  | { open: true; mode: "TEST" | "LIVE" }
  | { open: false; reason: PaymentsClosedReason };

export function decidePayments(facts: {
  mode: PaymentsMode;
  keyKind: StripeKeyKind;
  liveSite: boolean;
}): PaymentsDecision {
  // First, and whatever the switch says: a live key never works off the live site.
  if (facts.keyKind === "live" && !facts.liveSite) return { open: false, reason: "live-key-off-site" };
  if (facts.mode === "OFF") return { open: false, reason: "off" };
  if (facts.keyKind === "none") return { open: false, reason: "no-key" };
  if (facts.keyKind === "unknown") return { open: false, reason: "unknown-key" };
  const wanted = facts.mode === "LIVE" ? "live" : "test";
  if (facts.keyKind !== wanted) return { open: false, reason: "key-mismatch" };
  return { open: true, mode: facts.mode };
}

/** What the admin reads beside the switch when payments are closed. English: admin only. */
export const PAYMENTS_CLOSED_ADMIN_TEXT: Record<PaymentsClosedReason, string> = {
  off: "Online payments are off. Customers see \"Request this design\" in place of Buy Now.",
  "no-key": "The switch is on, but no Stripe key is loaded on this server, so checkout stays closed.",
  "unknown-key": "The Stripe key on this server is not a test key or a live key, so checkout stays closed.",
  "key-mismatch":
    "The switch and the Stripe key do not match (Test needs a test key, Live needs a live key), so checkout stays closed.",
  "live-key-off-site": "A live Stripe key is loaded on a development machine. Use test keys here.",
};

/**
 * Whether a signed message from Stripe is processed. Stripe marks every message as live or
 * test ("livemode"). With the switch on Test or Live the message must be of that kind. With
 * the switch Off, messages still arrive for orders already paid (a refund, a dispute, a
 * checkout finished a minute after switching off); they are processed when they are of the
 * kind of the key loaded here, so switching off never loses a payment. A live message is
 * never processed off the live site.
 */
export type WebhookSkipReason = "live-message-off-site" | "test-message-while-live" | "live-message-while-test" | "no-matching-key";

export function webhookVerdict(facts: {
  mode: PaymentsMode;
  keyKind: StripeKeyKind;
  liveSite: boolean;
  livemode: boolean;
}): { process: true } | { process: false; reason: WebhookSkipReason } {
  if (facts.livemode && !facts.liveSite) return { process: false, reason: "live-message-off-site" };
  if (facts.mode === "LIVE") return facts.livemode ? { process: true } : { process: false, reason: "test-message-while-live" };
  if (facts.mode === "TEST") return facts.livemode ? { process: false, reason: "live-message-while-test" } : { process: true };
  const expected = facts.keyKind === "live" ? true : facts.keyKind === "test" ? false : null;
  return expected === facts.livemode ? { process: true } : { process: false, reason: "no-matching-key" };
}

export const WEBHOOK_SKIP_ADMIN_TEXT: Record<WebhookSkipReason, string> = {
  "live-message-off-site": "A live message arrived somewhere that is not the live site",
  "test-message-while-live": "A test message arrived while the switch was on Live",
  "live-message-while-test": "A live message arrived while the switch was on Test",
  "no-matching-key": "The message did not match the Stripe key loaded here (switch Off)",
};

/**
 * The sentence the payment route answers with when online payments are closed, whatever the
 * reason: a visitor is never told which. The same words as the dictionary's
 * `checkout.refusals.notOpen` (a test checks), so the Pay button shows it in both languages.
 */
export const PAYMENTS_CLOSED_PUBLIC_MESSAGE =
  "Online payment is not open yet. Please email support@thibut.com and we will help you place your order.";
