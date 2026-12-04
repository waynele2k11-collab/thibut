/** The addresses of design help, in one place for the routes, the panel and the tests. */
export const BACKGROUNDS_ROUTE = "/api/admin/design-help/backgrounds";
/** Upscales one generated background, named by id (AU-3c). */
export const UPSCALE_ROUTE = "/api/admin/design-help/upscale";

export function conceptUrl(requestId: string, conceptId: string): string {
  return `/api/admin/custom-orders/${requestId}/concepts/${conceptId}`;
}

/** A temporary generated image (no request); only the admin who made it can read it. */
export function tempImageUrl(imageId: string): string {
  return `/api/admin/design-help/images/${imageId}`;
}

/** True when a writing request was sent from this site's own pages. */
export function sentFromThisSite(headers: { get(name: string): string | null }): boolean {
  const origin = headers.get("origin");
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** True for a body declared as JSON. A form or a file upload is not accepted. */
export function isJsonBody(headers: { get(name: string): string | null }): boolean {
  return (headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase() === "application/json";
}
