import "server-only";
import { NextResponse } from "next/server";
import { legacyApiClosed } from "@/lib/security/legacy-api";
import { z } from "zod";
import { PricingValidationError } from "@/lib/pricing/quote";
import {
  RateLimitError,
  enforceDistributedRateLimit,
  getClientIpFromHeaders,
} from "@/lib/security/rate-limit";
import {
  CheckoutHttpError,
  GalleryCheckoutSchema,
  assertOnlinePaymentsOpen,
  assertStripeConfigured,
  createGalleryCheckoutSession,
  resolveCallerIdentity,
} from "@/lib/services/CheckoutService";
import { errorSummary } from "@/lib/security/log-safe";

export async function POST(req: Request) {
  // Paused with the public Studio (SEC-H2): answers 404 and does nothing.
  const closed = legacyApiClosed("/api/checkout/gallery");
  if (closed) return closed;

  try {
    await assertOnlinePaymentsOpen();
    assertStripeConfigured();
  } catch (err: unknown) {
    if (err instanceof CheckoutHttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: "Payment service is not configured" },
      { status: 503 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Request body must be valid JSON" },
      { status: 400 }
    );
  }

  const parsed = GalleryCheckoutSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid gallery checkout payload" },
      { status: 400 }
    );
  }

  try {
    const caller = await resolveCallerIdentity();
    const rateKey = getClientIpFromHeaders(
      req.headers,
      caller.userId ?? caller.anonId
    );
    await enforceDistributedRateLimit({
      bucket: "api:checkout-gallery",
      key: rateKey,
      limit: 30,
      windowMs: 60_000,
    });

    const result = await createGalleryCheckoutSession(parsed.data, {
      userId: caller.userId,
      anonId: caller.anonId,
    });
    return NextResponse.json(result);
  } catch (err: unknown) {
    if (err instanceof RateLimitError) {
      return NextResponse.json(
        { error: err.message },
        {
          status: 429,
          headers: { "Retry-After": String(err.retryAfterSeconds) },
        }
      );
    }
    if (err instanceof CheckoutHttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof PricingValidationError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Invalid gallery checkout payload" },
        { status: 400 }
      );
    }
    console.error("[Checkout Gallery API] Error:", errorSummary(err));
    return NextResponse.json(
      { error: "Failed to initiate gallery checkout" },
      { status: 500 }
    );
  }
}
