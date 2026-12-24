import { NextRequest, NextResponse } from "next/server";
import { readBodyCapped } from "@/lib/custom-orders/read-body";
import { errorSummary } from "@/lib/security/log-safe";
import {
  FULFILLMENT_WEBHOOK_MAX_BODY_BYTES,
  TrackingWebhookPayloadSchema,
  verifyFulfillmentWebhookSignature,
} from "@/lib/fulfillment/trackingWebhook";
import {
  isProductionJobsSchemaMissing,
  processFulfillmentTrackingWebhook,
} from "@/lib/fulfillment/fulfillmentService";

/**
 * Signed fulfillment tracking webhook endpoint (`POST /api/webhooks/fulfillment`, Wave 5 / TB-M06).
 *
 * Verifies HMAC-SHA256 signature + 5-minute timestamp replay window against
 * `FULFILLMENT_WEBHOOK_SECRET` (fails closed when unset), enforces a streaming 64 KB body cap
 * (`readBodyCapped`, audit W5-H1), validates strictly with Zod, and settles idempotently via
 * `WebhookEvent` leases.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const secret = process.env.FULFILLMENT_WEBHOOK_SECRET?.trim() ?? "";
  if (secret.length < 16) {
    return NextResponse.json({ error: "Fulfillment webhook not configured" }, { status: 503 });
  }

  // Audit W5-H1: fast-reject oversized Content-Length, then stream with readBodyCapped so an
  // unauthenticated chunked POST can never buffer an unbounded body into memory.
  const declaredLen = Number.parseInt(request.headers.get("content-length") ?? "", 10);
  if (Number.isFinite(declaredLen) && declaredLen > FULFILLMENT_WEBHOOK_MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Payload too large" }, { status: 413 });
  }

  const capped = await readBodyCapped(request.body, FULFILLMENT_WEBHOOK_MAX_BODY_BYTES);
  if (!capped.ok) {
    return NextResponse.json(
      { error: capped.reason === "too-large" ? "Payload too large" : "Could not read request body" },
      { status: capped.reason === "too-large" ? 413 : 400 }
    );
  }
  if (capped.bytes.byteLength === 0) {
    return NextResponse.json({ error: "Empty request body" }, { status: 400 });
  }
  const rawBody = Buffer.from(capped.bytes).toString("utf8");

  const verified = verifyFulfillmentWebhookSignature({
    rawBody,
    timestampHeader: request.headers.get("x-thibut-fulfillment-timestamp"),
    signatureHeader: request.headers.get("x-thibut-fulfillment-signature"),
    secret,
  });
  if (!verified.ok) {
    return NextResponse.json({ error: "Unauthorized webhook signature" }, { status: 401 });
  }

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Malformed JSON payload" }, { status: 400 });
  }

  const parsed = TrackingWebhookPayloadSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid tracking webhook payload" }, { status: 400 });
  }

  try {
    const result = await processFulfillmentTrackingWebhook(parsed.data);
    return NextResponse.json(result.body, { status: result.httpStatus });
  } catch (error: unknown) {
    if (isProductionJobsSchemaMissing(error)) {
      return NextResponse.json(
        { error: "Fulfillment schema migration pending" },
        { status: 503 }
      );
    }
    console.error("[Fulfillment Webhook] Failed to process event:", errorSummary(error));
    return NextResponse.json({ error: "Fulfillment webhook processing failed" }, { status: 500 });
  }
}
