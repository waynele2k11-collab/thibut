import "server-only";
/**
 * The guards the old Studio's route handlers and server actions start with. Which service is
 * closed and which is admin only is decided in legacy-api-paths.ts and nowhere else.
 *
 * A refusal is always the same small 404 and is silent: no body is read, nothing is looked up
 * for a visitor, nothing is sent to an outside service, nothing is logged.
 */
import {
  LEGACY_ADMIN_ONLY_API_PATHS,
  LEGACY_CLOSED_API_PATHS,
  LEGACY_CLOSED_BODY,
  LEGACY_CLOSED_HEADERS,
  LEGACY_DIRECT_CHECKOUT_PAUSED,
  type LegacyAdminOnlyApiPath,
  type LegacyClosedApiPath,
} from "./legacy-api-paths";
// The one origin check of the admin routes (a pure module).
import { sentFromThisSite } from "@/lib/design-help/routes";

type Gate = "enforce" | "open";
type AdminCheck = () => Promise<boolean>;

let gate: Gate = "enforce";
let adminCheckOverride: AdminCheck | null = null;

async function isSignedInAdmin(): Promise<boolean> {
  const { assertAdminApi } = await import("@/utils/admin/auth");
  await assertAdminApi();
  return true;
}

function notFound(): Response {
  return new Response(LEGACY_CLOSED_BODY, { status: 404, headers: LEGACY_CLOSED_HEADERS });
}

async function adminAllowed(): Promise<boolean> {
  try {
    return (await (adminCheckOverride ?? isSignedInAdmin)()) === true;
  } catch {
    // Not signed in, admin not configured, or the check itself failed: closed either way.
    return false;
  }
}

/**
 * First line of a closed handler: `const closed = legacyApiClosed(path); if (closed) return closed;`
 * Returns the 404 while the path is on the closed list, and null once it is taken off.
 */
export function legacyApiClosed(path: LegacyClosedApiPath): Response | null {
  if (gate === "open") return null;
  return (LEGACY_CLOSED_API_PATHS as readonly string[]).includes(path) ? notFound() : null;
}

/**
 * First line of an admin-only handler. Returns the 404 unless a signed-in admin sent the
 * request (and, for anything but a read, sent it from a page of this site); null lets the
 * handler carry on. Null also once the path is taken off the admin-only list.
 */
export async function legacyApiAdminOnly(
  path: LegacyAdminOnlyApiPath,
  request: Request
): Promise<Response | null> {
  if (gate === "open") return null;
  if (!(LEGACY_ADMIN_ONLY_API_PATHS as readonly string[]).includes(path)) return null;
  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD" && !sentFromThisSite(request.headers)) return notFound();
  return (await adminAllowed()) ? null : notFound();
}

/**
 * The same rule for the old Studio's server actions (src/app/actions/composition.ts), which
 * only the Admin Studio still uses. True means "carry on".
 */
export async function legacyActionAllowed(): Promise<boolean> {
  if (gate === "open") return true;
  return adminAllowed();
}

/** True while the old Studio's direct purchase is refused (see legacy-api-paths.ts). */
export function legacyDirectCheckoutPaused(): boolean {
  return gate !== "open" && LEGACY_DIRECT_CHECKOUT_PAUSED;
}

/** For /api/checkout: the closed answer for a request that is not the cart form, else null. */
export function legacyDirectCheckoutClosed(): Response | null {
  return legacyDirectCheckoutPaused() ? notFound() : null;
}

/**
 * Tests only. "open" lets the older Studio suites keep exercising the paused code as a
 * visitor; a test checks that nothing under src/ calls this. Refused on a live build.
 */
export function setLegacyApiGateForTests(next: Gate): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error("setLegacyApiGateForTests is not available in production");
  }
  gate = next;
}

/** Tests only: stand in for the admin session check (null restores the real one). */
export function setLegacyAdminCheckForTests(check: AdminCheck | null): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error("setLegacyAdminCheckForTests is not available in production");
  }
  adminCheckOverride = check;
}
