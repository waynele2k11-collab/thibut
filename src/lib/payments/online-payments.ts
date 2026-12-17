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

/** Shorter than any real Stripe secret key by a wide margin. */
const SHORTEST_PLAUSIBLE_KEY = 20;

/**
 * A value copied from a template is not a key: `sk_test_placeholder`, `sk_test_your_key_here`,
 * `sk_live_xxxxxxxxxxxx`, `sk_test_example`, `sk_test_replace_me`, or anything too short.
 * "your" counts only as a whole word and "x" only six or more in a row, because a real key is
 * about a hundred random letters and digits and could hold "your" or "xxx" by chance.
 */
function looksLikeTemplateKey(key: string): boolean {
  const lower = key.toLowerCase();
  return (
    key.length < SHORTEST_PLAUSIBLE_KEY ||
    lower.includes("placeholder") ||
    lower.includes("example") ||
    lower.includes("replace_me") ||
    lower.includes("changeme") ||
    /(^|[_-])your([_-]|$)/.test(lower) ||
    /x{6,}/.test(lower)
  );
}

export function stripeKeyKind(raw: string | undefined | null): StripeKeyKind {
  const key = raw?.trim() ?? "";
  if (!key) return "none";
  const prefix = /^(?:sk|rk)_(test|live)_/.exec(key);
  if (prefix && looksLikeTemplateKey(key)) return "none";
  if (!prefix) return /placeholder|example|replace_me|changeme/i.test(key) ? "none" : "unknown";
  return prefix[1] === "live" ? "live" : "test";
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

/**
 * Which environment this server is, for the stored switch: each has its own row, so saving
 * Test on the Mac or on a preview that shares a database with the live site cannot change
 * what the live site does. Decided from VERCEL_ENV alone: NODE_ENV is "production" on a local
 * build on the Mac as well, and that must never count as the live site.
 */
export const PAYMENTS_ENVIRONMENTS = ["production", "preview", "development"] as const;
export type PaymentsEnvironment = (typeof PAYMENTS_ENVIRONMENTS)[number];

export function paymentsEnvironment(env: Record<string, string | undefined> = process.env): PaymentsEnvironment {
  if (env.VERCEL_ENV === "production") return "production";
  if (env.VERCEL_ENV === "preview") return "preview";
  return "development";
}

export const PAYMENTS_ENVIRONMENT_LABELS: Record<PaymentsEnvironment, string> = {
  production: "Production (the live site)",
  preview: "Preview (a Vercel preview deployment)",
  development: "Development (this computer, or any server that is not on Vercel)",
};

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
 * What happens to a message from Stripe whose signature is good. Stripe marks every message
 * live or test ("livemode"). The switch is NOT asked: it governs starting new payments, not
 * recording what Stripe says has happened (security review PS-M1). What decides is the kind
 * of key loaded on this server and where the server is:
 *
 * - The message is of the same kind as the key: it is this server's own. It is processed.
 *   The one exception is a live message with a live key off the live site, where a live key
 *   is never used: it is refused with a 503 so that Stripe sends it again, never thrown away.
 * - The message is of the other kind than the key: it belongs to the other environment. On
 *   the live site a LIVE message is still never thrown away (a test key may be loaded there
 *   by mistake while customers are paying): 503, Stripe sends it again. Everywhere else it is
 *   acknowledged (200), not processed, and written down.
 * - No usable key is loaded: nothing can be told. 503, Stripe sends it again.
 *
 * So a live message that reaches the live site is either processed or asked for again;
 * nothing answers it "received" and drops it.
 */
export type WebhookOutcome = "process" | "acknowledge" | "retry";
export type WebhookSkipReason =
  | "test-message-live-key"
  | "live-message-test-key"
  | "live-message-test-key-live-site"
  | "live-message-off-site"
  | "no-usable-key";

export function webhookVerdict(facts: {
  keyKind: StripeKeyKind;
  liveSite: boolean;
  livemode: boolean;
}): { outcome: "process" } | { outcome: "acknowledge" | "retry"; reason: WebhookSkipReason } {
  if (facts.keyKind !== "live" && facts.keyKind !== "test") return { outcome: "retry", reason: "no-usable-key" };
  const keyIsLive = facts.keyKind === "live";
  if (keyIsLive === facts.livemode) {
    if (facts.livemode && !facts.liveSite) return { outcome: "retry", reason: "live-message-off-site" };
    return { outcome: "process" };
  }
  if (facts.livemode) {
    return facts.liveSite
      ? { outcome: "retry", reason: "live-message-test-key-live-site" }
      : { outcome: "acknowledge", reason: "live-message-test-key" };
  }
  return { outcome: "acknowledge", reason: "test-message-live-key" };
}

export const WEBHOOK_SKIP_ADMIN_TEXT: Record<WebhookSkipReason, string> = {
  "test-message-live-key": "A test message arrived at a server with a live key. Acknowledged, not processed",
  "live-message-test-key": "A live message arrived at a server with a test key (not the live site). Acknowledged, not processed",
  "live-message-test-key-live-site":
    "A LIVE message arrived at the live site while a test key was loaded. Not processed; Stripe will send it again. Put the live key back",
  "live-message-off-site": "A live message arrived at a server that is not the live site. Not processed; Stripe will send it again",
  "no-usable-key": "A message arrived while no usable Stripe key was loaded. Not processed; Stripe will send it again",
};

/**
 * The sentence the payment route answers with when online payments are closed, whatever the
 * reason: a visitor is never told which. The same words as the dictionary's
 * `checkout.refusals.notOpen` (a test checks), so the Pay button shows it in both languages.
 */
export const PAYMENTS_CLOSED_PUBLIC_MESSAGE =
  "Online payment is not open yet. Please email support@thibut.com and we will help you place your order.";
