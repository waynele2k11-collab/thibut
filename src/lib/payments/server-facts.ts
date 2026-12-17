/**
 * Facts about this server that the admin's "Online payments" page shows and the start-up
 * check logs. Pure: each answers from the environment it is given, by presence only. No
 * value of any secret is returned, logged or shown.
 */
import { isLiveSite, stripeKeyKind } from "./online-payments";

type Env = Record<string, string | undefined>;

/** True when the rate limits are shared between server instances (Upstash is configured). */
export function sharedRateLimitConfigured(env: Env = process.env): boolean {
  return Boolean(env.UPSTASH_REDIS_REST_URL?.trim() && env.UPSTASH_REDIS_REST_TOKEN?.trim());
}

export function webhookSecretPresent(env: Env = process.env): boolean {
  return Boolean(env.STRIPE_WEBHOOK_SECRET?.trim());
}

/**
 * Lines for the server log when the server starts: at most one about the rate limits and one
 * about a live key in the wrong place. Security audit of 15 Dec 2026, SEC-H3 and SEC-M4.
 */
export function startUpWarnings(env: Env = process.env): string[] {
  const lines: string[] = [];
  if (env.NODE_ENV === "production" && !sharedRateLimitConfigured(env)) {
    lines.push(
      "[RateLimit] UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are not set: rate limits are counted per server instance, not shared. Set both before the site is linked publicly."
    );
  }
  if (stripeKeyKind(env.STRIPE_SECRET_KEY) === "live" && !isLiveSite(env)) {
    lines.push("[Payments] A live Stripe key is loaded on a development machine. Use test keys here. Checkout is refused.");
  }
  return lines;
}
