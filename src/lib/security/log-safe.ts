/**
 * What may be written to a log about a caught error (security audit of 15 Dec 2026, SEC-M6).
 * Pure: no imports, safe in server and browser code.
 *
 * An error's message can carry the values that made it fail: an email, an address, a fragment
 * of a database query, a request id from a payment provider with customer details beside it.
 * Logs are kept by the host and read by anyone with project access, so only the error's name
 * is written, plus three short identifiers that providers attach and that help find the
 * failure in their own dashboards: `type` and `code` (Stripe, Prisma's "P2002") and
 * `requestId` (Stripe). Each is written only when it is a short plain token.
 */

const TOKEN = /^[A-Za-z0-9_.-]{1,80}$/;
const DETAIL_KEYS = ["type", "code", "requestId"] as const;

export function errorSummary(error: unknown): string {
  if (!(error instanceof Error)) return "UnknownError";
  const name = TOKEN.test(error.name) ? error.name : "Error";
  const parts = [name];
  const details = error as unknown as Partial<Record<(typeof DETAIL_KEYS)[number], unknown>>;
  for (const key of DETAIL_KEYS) {
    const value = details[key];
    if (typeof value === "string" && TOKEN.test(value)) parts.push(`${key}=${value}`);
  }
  return parts.join(" ");
}
