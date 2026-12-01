/**
 * Makes an address from a browser's CSP report safe to log (review finding CO-M2). Pure.
 *
 * - A query string or fragment is never kept.
 * - Anything under /r/ is a customer's private link: the token is the secret, so the path is
 *   logged as "/r/[token]" and nothing after it survives.
 */
const CSP_KEYWORDS = new Set([
  "inline",
  "eval",
  "self",
  "blob",
  "data",
  "wasm-eval",
  "trusted-types-sink",
  "none",
]);

/** Paths whose next segment is a secret. Matched without regard to case or doubled slashes. */
const PRIVATE_PATH = /^\/+r(\/|$)/i;

function safePath(pathname: string): string {
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    // Not valid percent-encoding: judge the raw text.
  }
  if (PRIVATE_PATH.test(pathname) || PRIVATE_PATH.test(decoded)) return "/r/[token]";
  return pathname;
}

export function sanitizeReportedUri(rawUri: string | undefined): string {
  if (!rawUri) return "";
  const trimmed = rawUri.trim();
  if (!trimmed) return "";

  const lower = trimmed.toLowerCase();
  if (CSP_KEYWORDS.has(lower)) {
    return lower;
  }

  try {
    const parsed = new URL(trimmed);
    return `${parsed.origin}${safePath(parsed.pathname)}`.slice(0, 512);
  } catch {
    const withoutQuery = trimmed.split(/[?#]/)[0] ?? "";
    // A relative address, or one the parser refuses: the same rule for the private path.
    // Redacting too much is harmless here; logging a token is not.
    if (/(^|\/)r(\/|%2f)/i.test(withoutQuery)) return "/r/[token]";
    return withoutQuery.slice(0, 512);
  }
}
