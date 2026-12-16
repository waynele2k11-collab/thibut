/**
 * The old Studio's services, and what happens to each while the Studio is paused. Pure: no
 * imports, so the proxy and the route handlers can both read it.
 *
 * The public Studio and gallery pages are only redirected (next.config.ts); their services
 * stayed reachable by address. Security audit of 15 Dec 2026, finding SEC-H2.
 *
 * CLOSED: nothing on the site calls it. It answers 404 and does no work. Two layers enforce
 * that from this one list: src/proxy.ts refuses the address before any handler starts, and
 * the handler's own first line (legacyApiClosed, in legacy-api.ts) refuses again, because a
 * request can be sent so that it skips the proxy (a prefetch header).
 *
 * ADMIN ONLY: the Admin Studio (sample builder) and the admin gallery form still call it. The
 * handler asks for the admin session before anything else and answers 404 without one. The
 * proxy does not decide this: only the database knows whether a session is still good.
 *
 * To reopen a service for visitors, remove it from the list here; nothing else was deleted.
 */
export const LEGACY_CLOSED_API_PATHS = [
  "/api/personalization/detect-language",
  "/api/personalization/generate",
  "/api/checkout/gallery",
] as const;

export const LEGACY_ADMIN_ONLY_API_PATHS = [
  "/api/personalization/analyze",
  "/api/backgrounds/generate",
  "/api/uploads/background",
] as const;

/**
 * The old Studio's own purchase: /api/checkout (which stays open for the shop's cart) used to
 * accept a Studio session in place of a cart, `{ sessionId | personalizationVersionId, … }`,
 * the digital download included. While this is true that form is refused with the closed
 * answer, in the route and again in CheckoutService, and only `{ cartId }` is accepted.
 */
export const LEGACY_DIRECT_CHECKOUT_PAUSED: boolean = true;

export type LegacyClosedApiPath = (typeof LEGACY_CLOSED_API_PATHS)[number];
export type LegacyAdminOnlyApiPath = (typeof LEGACY_ADMIN_ONLY_API_PATHS)[number];

/**
 * The address as the router will read it: percent-encoding undone (twice, for an address
 * encoded twice), back-slashes as slashes, repeated slashes as one, lower case, without a
 * "/vi" prefix and without a trailing slash. Deliberately wider than the router: an address
 * the router would not match costs nothing to refuse.
 */
export function normaliseApiPath(pathname: string): string {
  let path = pathname;
  for (let round = 0; round < 2 && path.includes("%"); round += 1) {
    try {
      path = decodeURIComponent(path);
    } catch {
      break;
    }
  }
  path = path.replace(/\\/g, "/").replace(/\/{2,}/g, "/").toLowerCase();
  if (!path.startsWith("/")) path = `/${path}`;
  while (path === "/vi" || path.startsWith("/vi/")) path = path.slice(3) || "/";
  if (path.length > 1) path = path.replace(/\/+$/, "");
  return path;
}

function under(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

/** True when the address is one of the closed services, however it is spelled. */
export function isLegacyClosedApiPath(pathname: string): boolean {
  const path = normaliseApiPath(pathname);
  return LEGACY_CLOSED_API_PATHS.some((prefix) => under(path, prefix));
}

/** The one answer of a closed service. A new object each time: a Response is read once. */
export const LEGACY_CLOSED_BODY = '{"error":"Not found"}';
export const LEGACY_CLOSED_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
} as const;
