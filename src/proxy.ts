import { NextResponse, type NextRequest } from "next/server";
import { withSecurityHeaders } from "@/lib/security/headers";
import {
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE,
  LOCALE_HEADER,
  SUGGEST_HEADER,
  SUGGEST_SEEN_COOKIE,
  decideProxy,
  markedLocale,
  shouldSuggestVietnamese,
} from "@/i18n/locale";
import { isReleased } from "@/i18n/release";
import {
  LEGACY_CLOSED_BODY,
  LEGACY_CLOSED_HEADERS,
  isLegacyClosedApiPath,
} from "@/lib/security/legacy-api-paths";

/**
 * Security headers for every page request, and the Vietnamese addresses.
 *
 * "/vi/personal" shows the route "/personal" with the request marked Vietnamese. The mark is
 * a request header this function always writes itself, so a copy sent by a browser is
 * replaced. Admin, API routes, framework files and stored pictures have no /vi address (404);
 * the private order link has one address only (redirect). Rules: src/i18n/locale.ts.
 *
 * The private order page ("/r/<token>") is the one page whose language is not in its path:
 * "?lang=vi" marks it Vietnamese, once its section is released (src/i18n/release.ts).
 */
export async function proxy(request: NextRequest) {
  // The old Studio's closed services (SEC-H2) are refused here, before any handler starts,
  // however the address is spelled ("/vi" in front, percent-encoded, upper case). Each
  // handler refuses again on its own: a request can be sent so that it skips this function.
  if (isLegacyClosedApiPath(request.nextUrl.pathname)) {
    return new NextResponse(LEGACY_CLOSED_BODY, { status: 404, headers: LEGACY_CLOSED_HEADERS });
  }

  const decision = decideProxy(request.nextUrl.pathname);

  if (decision.kind === "notFound") {
    return new NextResponse(null, { status: 404 });
  }
  if (decision.kind === "redirect") {
    const target = request.nextUrl.clone();
    target.pathname = decision.path;
    return NextResponse.redirect(target, 307);
  }

  const choice = request.cookies.get(LOCALE_COOKIE)?.value;
  const suggest = shouldSuggestVietnamese({
    locale: decision.locale,
    path: decision.path,
    acceptLanguage: request.headers.get("accept-language"),
    choiceCookie: choice,
    seenCookie: request.cookies.get(SUGGEST_SEEN_COOKIE)?.value,
  });
  // An English address is English, except the private order page read with "?lang=vi".
  const locale = markedLocale(decision, request.nextUrl.searchParams.get("lang"), isReleased("request"));
  const requestHeaders = {
    [LOCALE_HEADER]: locale,
    [SUGGEST_HEADER]: suggest ? "1" : "",
  };

  if (decision.kind === "pass") {
    return withSecurityHeaders(request, { requestHeaders });
  }

  const rewriteTo = request.nextUrl.clone();
  rewriteTo.pathname = decision.path;
  const response = withSecurityHeaders(request, { requestHeaders, rewriteTo });
  // Arriving on a Vietnamese address is the visitor's choice; remember it (works without
  // JavaScript). The cookie never redirects an English address.
  if (choice !== "vi") {
    response.cookies.set(LOCALE_COOKIE, "vi", {
      path: "/",
      maxAge: LOCALE_COOKIE_MAX_AGE,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });
  }
  return response;
}

export const config = {
  matcher: [
    {
      source:
        "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|ttf|otf|woff|woff2)$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
    // Vietnamese addresses exist only through this proxy, so it also handles their
    // prefetches (which the rule above leaves out).
    "/vi",
    "/vi/:path*",
    // The private order page takes its language from "?lang=", which only this proxy reads,
    // so its prefetches are handled too.
    "/r/:path*",
    // A request that arrives carrying one of the proxy's own marks is always handled, so the
    // forged mark is replaced even on a prefetch. (Written out: this list must be static.
    // A test checks the names against LOCALE_HEADER and SUGGEST_HEADER.)
    { source: "/:path*", has: [{ type: "header", key: "x-thibut-locale" }] },
    { source: "/:path*", has: [{ type: "header", key: "x-thibut-suggest-vi" }] },
    // The old Studio's closed services are refused on every request, prefetches included.
    // (Written out for the same reason; a test checks the list against
    // LEGACY_CLOSED_API_PATHS in src/lib/security/legacy-api-paths.ts.)
    "/api/personalization/detect-language/:path*",
    "/api/personalization/generate/:path*",
    "/api/checkout/gallery/:path*",
  ],
};
