/**
 * Per-request security headers: the nonce, the Content-Security-Policy and HSTS.
 * Called by src/proxy.ts for every page request.
 *
 * It no longer refreshes any sign-in session. Admin access is checked in each page and action
 * (src/utils/admin/auth.ts); customers are guests. The proxy is not a security boundary.
 */
import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

const HSTS_HEADER_VALUE = "max-age=63072000; includeSubDomains; preload";

export const CSP_REPORT_TO_HEADER_VALUE = JSON.stringify({
  group: "csp-endpoint",
  max_age: 10886400,
  endpoints: [{ url: "/api/csp-report" }],
});

export function buildCspHeader(
  nonce: string,
  isDev = process.env.NODE_ENV === "development"
): string {
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://js.stripe.com${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data: https://files.cdn.printful.com https://*.public.blob.vercel-storage.com https://*.blob.vercel-storage.com",
    "font-src 'self' data:",
    `connect-src 'self' https://api.stripe.com${isDev ? " ws: http:" : ""}`,
    "frame-src 'self' https://js.stripe.com https://hooks.stripe.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ];

  if (!isDev) {
    directives.push("upgrade-insecure-requests");
  }

  directives.push("report-uri /api/csp-report", "report-to csp-endpoint");

  return directives.join("; ");
}

export function applySecurityHeaders(
  response: NextResponse,
  cspHeaderValue: string
): NextResponse {
  response.headers.set("Content-Security-Policy", cspHeaderValue);
  response.headers.set("Report-To", CSP_REPORT_TO_HEADER_VALUE);
  response.headers.set("Reporting-Endpoints", 'csp-endpoint="/api/csp-report"');
  response.headers.set("Strict-Transport-Security", HSTS_HEADER_VALUE);
  return response;
}

export interface PassOnOptions {
  /** Show this address instead of the requested one (the browser's address does not change). */
  rewriteTo?: URL;
  /**
   * Request headers the page will read. Each one replaces whatever the browser sent under
   * that name, so a browser cannot supply them. An empty string removes the header.
   */
  requestHeaders?: Readonly<Record<string, string>>;
}

/**
 * Passes the request on with a fresh nonce and the security headers attached. With
 * `rewriteTo` the request is shown another route (the Vietnamese addresses, src/proxy.ts).
 */
export function withSecurityHeaders(request: NextRequest, options: PassOnOptions = {}): NextResponse {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const cspHeaderValue = buildCspHeader(nonce);

  const requestHeaders = new Headers(request.headers);
  for (const [name, value] of Object.entries(options.requestHeaders ?? {})) {
    if (value === "") requestHeaders.delete(name);
    else requestHeaders.set(name, value);
  }
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", cspHeaderValue);

  const init = { request: { headers: requestHeaders } };
  const response = options.rewriteTo
    ? NextResponse.rewrite(options.rewriteTo, init)
    : NextResponse.next(init);
  return applySecurityHeaders(response, cspHeaderValue);
}
