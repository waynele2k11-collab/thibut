import { NextRequest, NextResponse } from "next/server";
import { depositReturnKey } from "@/lib/custom-orders/runtime";
import {
  DEPOSIT_RETURN_COOKIE,
  DEPOSIT_RETURN_PATH,
  openDepositReturn,
} from "@/lib/custom-orders/upload-ticket";
import { privatePageAddress } from "@/app/r/[token]/result-codes";

const ALLOWED_DONE = new Set(["deposit-paid", "change-paid", "balance-paid"] as const);

/**
 * Tokenless Stripe return endpoint for custom-order deposits (Wave 4a audit W4A-C1).
 *
 * Stripe Checkout receives only `/custom/deposit-return?result=...` (never `/r/[token]`), so
 * the customer's private bearer token is never transmitted to Stripe or stored in
 * `WebhookEvent.payloadJson`. This handler opens and clears the short-lived HttpOnly cookie
 * sealed before checkout and redirects the browser back to its private link.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const result = request.nextUrl.searchParams.get("result") ?? "";
  const rawCookie = request.cookies.get(DEPOSIT_RETURN_COOKIE)?.value;
  const key = depositReturnKey();
  const payload = key ? openDepositReturn(rawCookie, key, new Date()) : null;

  let targetPath = "/custom";
  if (payload) {
    if (result === "payment-cancelled") {
      targetPath = privatePageAddress(payload.token, {
        problem: "payment-cancelled",
        lang: payload.lang ?? undefined,
      });
    } else if (ALLOWED_DONE.has(result as "deposit-paid" | "change-paid" | "balance-paid")) {
      targetPath = privatePageAddress(payload.token, {
        done: result,
        lang: payload.lang ?? undefined,
      });
    } else {
      targetPath = privatePageAddress(payload.token, { lang: payload.lang ?? undefined });
    }
  }

  const response = NextResponse.redirect(new URL(targetPath, request.url), 303);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  response.cookies.set(DEPOSIT_RETURN_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: DEPOSIT_RETURN_PATH,
    maxAge: 0,
  });
  return response;
}
