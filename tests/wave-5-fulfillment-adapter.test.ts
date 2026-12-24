import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildMinimalVendorPacket,
  canTransitionJobStatus,
  redactVendorPacketForStorage,
  resolveShippingRoute,
} from "../src/lib/fulfillment/provider";
import { LocalSubcontractAdapter } from "../src/lib/fulfillment/localSubcontractAdapter";
import { PodAdapter, getFulfillmentProvider } from "../src/lib/fulfillment/podAdapter";
import { evaluateDispatchGates } from "../src/lib/fulfillment/dispatchGates";
import {
  TrackingWebhookPayloadSchema,
  clampWebhookOccurredAt,
  signFulfillmentWebhookPayload,
  verifyFulfillmentWebhookSignature,
} from "../src/lib/fulfillment/trackingWebhook";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// ── 1. Additive Migration 0029 Safety, Partial Unique Indexes & Column Parity (W5-C3, W5-L2)

test("migration 0029_production_jobs is strictly additive with partial unique indexes and exact column parity with schema.prisma", () => {
  const sql = read("prisma/migrations/0029_production_jobs/migration.sql");
  const schema = read("prisma/schema.prisma");

  assert.match(sql, /CREATE TABLE "ProductionMaker"/);
  assert.match(sql, /CREATE TABLE "ProductionJob"/);
  assert.match(sql, /CREATE TABLE "ProductionJobEvent"/);
  assert.match(sql, /'LOCAL_SUBCONTRACT', 'POD'/);
  assert.match(sql, /'VIA_THIBUT', 'DIRECT_FROM_MAKER'/);
  assert.match(sql, /CHECK \("completedJobsCount" >= 0\)/);
  assert.match(sql, /ON DELETE RESTRICT/);
  // Audit W5-C3: partial unique indexes enforce at most one active job per line / custom order
  assert.match(sql, /CREATE UNIQUE INDEX "ProductionJob_active_item_uidx"/);
  assert.match(sql, /CREATE UNIQUE INDEX "ProductionJob_active_custom_uidx"/);
  assert.equal(/\b(ALTER TABLE|DROP TABLE|DROP COLUMN)\b/i.test(sql), false, "0029 must be strictly additive");

  // Audit W5-L2: column-by-column parity between SQL CREATE TABLE and prisma/schema.prisma
  const expectedColumns: Record<string, string[]> = {
    ProductionMaker: [
      "id",
      "code",
      "name",
      "adapterKind",
      "defaultShippingRoute",
      "completedJobsCount",
      "active",
      "createdAt",
      "updatedAt",
    ],
    ProductionJob: [
      "id",
      "orderId",
      "orderItemId",
      "designRequestId",
      "makerId",
      "adapterKind",
      "shippingRoute",
      "vendorReference",
      "idempotencyKey",
      "approvedFileSha256",
      "packetSummaryJson",
      "status",
      "trackingCarrier",
      "trackingNumber",
      "qcNotes",
      "dispatchedBy",
      "dispatchedAt",
      "shippedAt",
      "deliveredAt",
      "createdAt",
      "updatedAt",
    ],
    ProductionJobEvent: ["id", "jobId", "actor", "type", "detail", "createdAt"],
  };

  for (const [modelName, cols] of Object.entries(expectedColumns)) {
    const start = schema.indexOf(`model ${modelName} {`);
    assert.ok(start >= 0, `schema.prisma missing model ${modelName}`);
    const block = schema.slice(start, schema.indexOf("\n}", start));
    for (const col of cols) {
      assert.match(sql, new RegExp(`"${col}"`), `0029 SQL missing column ${modelName}.${col}`);
      assert.match(block, new RegExp(`^\\s+${col}\\s+`, "m"), `schema.prisma missing ${modelName}.${col}`);
    }
  }
});

// ── 2. Founder Dec 22 Rule: First Order ALWAYS Routes via Thi Bút ────────────────────────

test("resolveShippingRoute: new maker (completedJobsCount < 1) ALWAYS routes VIA_THIBUT even if DIRECT requested", () => {
  assert.deepEqual(
    resolveShippingRoute({ makerCompletedJobsCount: 0, requestedRoute: "DIRECT_FROM_MAKER" }),
    { shippingRoute: "VIA_THIBUT", forcedViaThibut: true }
  );
  assert.deepEqual(
    resolveShippingRoute({ makerCompletedJobsCount: 0, requestedRoute: "VIA_THIBUT" }),
    { shippingRoute: "VIA_THIBUT", forcedViaThibut: false }
  );
  assert.deepEqual(
    resolveShippingRoute({ makerCompletedJobsCount: 1, requestedRoute: "DIRECT_FROM_MAKER" }),
    { shippingRoute: "DIRECT_FROM_MAKER", forcedViaThibut: false }
  );
  assert.deepEqual(
    resolveShippingRoute({ makerCompletedJobsCount: 5, requestedRoute: "VIA_THIBUT" }),
    { shippingRoute: "VIA_THIBUT", forcedViaThibut: false }
  );
});

// ── 3. Minimal Vendor Packet & Persisted PII Redaction (W5-M2) ───────────────────────────

test("buildMinimalVendorPacket & redactVendorPacketForStorage: zero email/phone/tokens and zero persisted street PII (W5-M2)", () => {
  const rawAddress = {
    name: "An Nguyen",
    email: "an@example.com",
    phone: "512-555-0199",
    token: "SECRET_PRIVATE_LINK_TOKEN",
    address: {
      line1: "123 Main St",
      city: "Austin",
      state: "TX",
      postal_code: "78701",
      country: "US",
    },
  };

  const viaThibut = buildMinimalVendorPacket({
    idempotencyKey: "job:ord-1:item-1:r1",
    orderNumber: "TBO-12345678",
    makerCode: "local-austin-acrylic",
    adapterKind: "LOCAL_SUBCONTRACT",
    shippingRoute: "VIA_THIBUT",
    productLabel: "Acrylic Plaque",
    sizeLabel: "5 × 7 in",
    sides: "single",
    quantity: 1,
    approvedFileSha256: "a".repeat(64),
    rawShippingAddress: rawAddress,
  });
  const viaJson = JSON.stringify(viaThibut);
  assert.deepEqual(viaThibut.destination, { mode: "VIA_THIBUT" });
  assert.equal(viaJson.includes("an@example.com"), false);
  assert.equal(viaJson.includes("512-555-0199"), false);
  assert.equal(viaJson.includes("123 Main St"), false);
  assert.equal(viaJson.includes("SECRET_PRIVATE_LINK_TOKEN"), false);

  const direct = buildMinimalVendorPacket({
    idempotencyKey: "job:ord-1:item-1:r1",
    orderNumber: "TBO-12345678",
    makerCode: "pod-us-west",
    adapterKind: "POD",
    shippingRoute: "DIRECT_FROM_MAKER",
    productLabel: "Fine Art Paper Print",
    sizeLabel: "8 × 10 in",
    sides: "single",
    quantity: 2,
    approvedFileSha256: null,
    rawShippingAddress: rawAddress,
  });
  const directJson = JSON.stringify(direct);
  assert.equal(direct.destination.mode, "DIRECT_FROM_MAKER");
  assert.equal(direct.destination.line1, "123 Main St");
  assert.equal(directJson.includes("an@example.com"), false);
  assert.equal(directJson.includes("512-555-0199"), false);

  // Audit W5-M2: persisted packetSummaryJson must NEVER duplicate recipient name, street, or ZIP
  const redacted = redactVendorPacketForStorage(direct);
  const redactedJson = JSON.stringify(redacted);
  assert.equal(redactedJson.includes("An Nguyen"), false);
  assert.equal(redactedJson.includes("123 Main St"), false);
  assert.equal(redactedJson.includes("78701"), false);
  assert.equal(redacted.destination.state, "TX");
  assert.equal(redacted.destination.country, "US");
  assert.match(redacted.destination.destinationSha256 ?? "", /^[a-f0-9]{64}$/);
});

// ── 4. Unified FulfillmentProvider Adapters (LocalSubcontract + Pod) ─────────────────────

test("LocalSubcontractAdapter & PodAdapter implement FulfillmentProvider with deterministic idempotent references", async () => {
  const local = getFulfillmentProvider("LOCAL_SUBCONTRACT");
  const pod = getFulfillmentProvider("POD");
  assert.ok(local instanceof LocalSubcontractAdapter);
  assert.ok(pod instanceof PodAdapter);
  assert.equal(local.getCapabilities().supportsViaThibut, true);
  assert.equal(pod.getCapabilities().supportsDirectShipping, true);

  const basePacket = buildMinimalVendorPacket({
    idempotencyKey: "job:ord-99:item-1:r1",
    orderNumber: "TBO-99999999",
    makerCode: "local-1",
    adapterKind: "LOCAL_SUBCONTRACT",
    shippingRoute: "VIA_THIBUT",
    productLabel: "Keepsake",
    sizeLabel: "4 × 4 in",
    sides: "single",
    quantity: 1,
    approvedFileSha256: "b".repeat(64),
  });

  const sub1 = await local.submitProductionJob(basePacket);
  const sub2 = await local.submitProductionJob(basePacket);
  assert.equal(sub1.vendorReference, sub2.vendorReference);
  assert.match(sub1.vendorReference, /^LSC-[A-F0-9]{12}$/);

  const podSub = await pod.submitProductionJob({ ...basePacket, adapterKind: "POD", makerCode: "pod-1" });
  assert.match(podSub.vendorReference, /^POD-[A-F0-9]{12}$/);
  assert.equal(podSub.dispatchedViaApi, false);

  const apiPod = new PodAdapter({
    async submit() {
      return { vendorReference: "EXT-POD-777" };
    },
  });
  const apiRes = await apiPod.submitProductionJob({ ...basePacket, adapterKind: "POD" });
  assert.equal(apiRes.vendorReference, "EXT-POD-777");
  assert.equal(apiRes.initialStatus, "ACCEPTED");
  assert.equal(apiRes.dispatchedViaApi, true);
});

// ── 5. Service-Layer Pre-Dispatch Gate Enforcement (W5-H2) ───────────────────────────────

test("evaluateDispatchGates (W5-H2): blocks unpaid, partially-refunded/completed, disputed deposit, digital items, held custom requests, revoked rights & invalid proofs", () => {
  const validBase = {
    orderStatus: "PAID",
    paymentStatus: "SUCCEEDED",
    hasDisputedOrRefundedPayment: false,
    isPhysicalItem: true,
    customRequestReady: true,
    hasShippingAddress: true,
    isArtistOwned: true,
    artistRightsValid: true,
    licenseRevoked: false,
    requiresApprovedProof: true,
    approvedProofBindingOk: true,
    approvedFileSha256: "c".repeat(64),
    makerActive: true,
    makerAdapterKind: "LOCAL_SUBCONTRACT" as const,
    requestedAdapterKind: "LOCAL_SUBCONTRACT" as const,
    makerCompletedJobsCount: 0,
    requestedShippingRoute: "DIRECT_FROM_MAKER" as const,
  };

  // Valid, but makerCompletedJobsCount=0 forces VIA_THIBUT!
  assert.deepEqual(evaluateDispatchGates(validBase), {
    ok: true,
    shippingRoute: "VIA_THIBUT",
    forcedViaThibut: true,
  });

  // PARTIALLY_REFUNDED and COMPLETED orders are refused by strict allowlist
  for (const status of ["PENDING_PAYMENT", "CANCELLED", "REFUNDED", "PARTIALLY_REFUNDED", "COMPLETED"]) {
    const res = evaluateDispatchGates({ ...validBase, orderStatus: status });
    assert.equal(res.ok, false, `must refuse orderStatus=${status}`);
    if (!res.ok) assert.ok(res.blockers.includes("ORDER_CLOSED_OR_REFUNDED"));
  }

  // Disputed/refunded custom deposit, digital-only item, held custom request
  const blocked = evaluateDispatchGates({
    ...validBase,
    hasDisputedOrRefundedPayment: true,
    isPhysicalItem: false,
    customRequestReady: false,
    artistRightsValid: false,
    licenseRevoked: true,
    approvedProofBindingOk: false,
    approvedFileSha256: "bad",
  });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) {
    assert.ok(blocked.blockers.includes("PAYMENT_DISPUTED_OR_REFUNDED"));
    assert.ok(blocked.blockers.includes("DIGITAL_ITEM_NOT_PHYSICAL"));
    assert.ok(blocked.blockers.includes("CUSTOM_REQUEST_NOT_READY"));
    assert.ok(blocked.blockers.includes("ARTIST_RIGHTS_INVALID"));
    assert.ok(blocked.blockers.includes("LICENSE_REVOKED"));
    assert.ok(blocked.blockers.includes("PROOF_APPROVAL_INVALID"));
    assert.ok(blocked.blockers.includes("APPROVED_FILE_SHA256_MISSING"));
  }

  // Direct shipping without address on experienced maker -> blocked
  const noAddr = evaluateDispatchGates({
    ...validBase,
    makerCompletedJobsCount: 3,
    hasShippingAddress: false,
    requestedShippingRoute: "DIRECT_FROM_MAKER",
  });
  assert.equal(noAddr.ok, false);
  if (!noAddr.ok) assert.ok(noAddr.blockers.includes("SHIPPING_ADDRESS_REQUIRED"));
});

// ── 6. Job State Machine & VIA_THIBUT Physical QC Enforcement (W5-C2) ────────────────────

test("canTransitionJobStatus (W5-C2): blocks VIA_THIBUT webhook SHIPPED/DELIVERED, blocks shipping VIA_THIBUT without QC_PASSED, and forbids EXCEPTION -> DELIVERED", () => {
  // VIA_THIBUT: webhooks can NEVER self-mark SHIPPED or DELIVERED!
  assert.equal(canTransitionJobStatus("ROUTED", "MANUFACTURING", "WEBHOOK", "VIA_THIBUT"), true);
  assert.equal(canTransitionJobStatus("MANUFACTURING", "SHIPPED", "WEBHOOK", "VIA_THIBUT"), false);
  assert.equal(canTransitionJobStatus("SHIPPED", "DELIVERED", "WEBHOOK", "VIA_THIBUT"), false);
  assert.equal(canTransitionJobStatus("QC_PASSED", "SHIPPED", "WEBHOOK", "VIA_THIBUT"), false);

  // VIA_THIBUT: Admin must record QC_PASSED before SHIPPED, then SHIPPED -> DELIVERED
  assert.equal(canTransitionJobStatus("ROUTED", "SHIPPED", "ADMIN", "VIA_THIBUT"), false);
  assert.equal(canTransitionJobStatus("ROUTED", "QC_PASSED", "ADMIN", "VIA_THIBUT"), true);
  assert.equal(canTransitionJobStatus("QC_PASSED", "SHIPPED", "ADMIN", "VIA_THIBUT"), true);
  assert.equal(canTransitionJobStatus("SHIPPED", "DELIVERED", "ADMIN", "VIA_THIBUT"), true);

  // DIRECT_FROM_MAKER: webhooks may report SHIPPED -> DELIVERED, but NEVER EXCEPTION -> DELIVERED
  assert.equal(canTransitionJobStatus("MANUFACTURING", "SHIPPED", "WEBHOOK", "DIRECT_FROM_MAKER"), true);
  assert.equal(canTransitionJobStatus("SHIPPED", "DELIVERED", "WEBHOOK", "DIRECT_FROM_MAKER"), true);
  assert.equal(canTransitionJobStatus("EXCEPTION", "DELIVERED", "WEBHOOK", "DIRECT_FROM_MAKER"), false);
  assert.equal(canTransitionJobStatus("EXCEPTION", "DELIVERED", "ADMIN", "DIRECT_FROM_MAKER"), false);
  assert.equal(canTransitionJobStatus("ROUTED", "QC_PASSED", "WEBHOOK", "DIRECT_FROM_MAKER"), false);
  assert.equal(canTransitionJobStatus("DELIVERED", "SHIPPED", "ADMIN", "DIRECT_FROM_MAKER"), false);
});

// ── 7. HMAC-SHA256 Tracking Webhook Hardening & Wiring (W5-H1, W5-H3, W5-M1, W5-M3, W5-M4)

test("verifyFulfillmentWebhookSignature & TrackingWebhookPayloadSchema (W5-M3): rejects leading zeros, ms timestamps, tampered bodies, URLs & control chars", () => {
  const secret = "whsec_test_fulfillment_secret_key_12345";
  const nowMs = Date.UTC(2026, 11, 24, 18, 0, 0);
  const ts = Math.floor(nowMs / 1000);
  const rawBody = JSON.stringify({
    eventId: "evt_track_001",
    vendorReference: "POD-ABCDEF123456",
    status: "SHIPPED",
    trackingCarrier: "USPS",
    trackingNumber: "9400111899223344556677",
  });
  const sig = signFulfillmentWebhookPayload(rawBody, ts, secret);

  assert.deepEqual(
    verifyFulfillmentWebhookSignature({
      rawBody,
      timestampHeader: String(ts),
      signatureHeader: sig,
      secret,
      nowMs,
    }),
    { ok: true }
  );

  // Leading zero timestamp & 13-digit ms timestamp -> BAD_TIMESTAMP
  assert.deepEqual(
    verifyFulfillmentWebhookSignature({
      rawBody,
      timestampHeader: `0${ts}`,
      signatureHeader: signFulfillmentWebhookPayload(rawBody, `0${ts}`, secret),
      secret,
      nowMs,
    }),
    { ok: false, reason: "BAD_TIMESTAMP" }
  );
  assert.deepEqual(
    verifyFulfillmentWebhookSignature({
      rawBody,
      timestampHeader: String(nowMs),
      signatureHeader: signFulfillmentWebhookPayload(rawBody, String(nowMs), secret),
      secret,
      nowMs,
    }),
    { ok: false, reason: "BAD_TIMESTAMP" }
  );

  // Tampered body -> BAD_SIGNATURE; replay > 5m -> EXPIRED
  const tampered = verifyFulfillmentWebhookSignature({
    rawBody: rawBody.replace("SHIPPED", "DELIVERED"),
    timestampHeader: String(ts),
    signatureHeader: sig,
    secret,
    nowMs,
  });
  assert.deepEqual(tampered, { ok: false, reason: "BAD_SIGNATURE" });
  const expired = verifyFulfillmentWebhookSignature({
    rawBody,
    timestampHeader: String(ts - 600),
    signatureHeader: signFulfillmentWebhookPayload(rawBody, ts - 600, secret),
    secret,
    nowMs,
  });
  assert.deepEqual(expired, { ok: false, reason: "EXPIRED" });

  // Strict tracking field validation rejects URLs, control chars, unknown fields, QC statuses
  assert.equal(TrackingWebhookPayloadSchema.safeParse(JSON.parse(rawBody)).success, true);
  assert.equal(
    TrackingWebhookPayloadSchema.safeParse({
      ...JSON.parse(rawBody),
      trackingNumber: "https://evil.example/phish",
    }).success,
    false
  );
  assert.equal(
    TrackingWebhookPayloadSchema.safeParse({
      ...JSON.parse(rawBody),
      trackingCarrier: "USPS\r\nX-Injected: 1",
    }).success,
    false
  );
  assert.equal(
    TrackingWebhookPayloadSchema.safeParse({ ...JSON.parse(rawBody), evilField: true }).success,
    false
  );

  // clampWebhookOccurredAt clamps absurd timestamps back to `now`
  const now = new Date(nowMs);
  assert.equal(clampWebhookOccurredAt("1970-01-01T00:00:00Z", now).getTime(), now.getTime());
  assert.equal(clampWebhookOccurredAt("2099-01-01T00:00:00Z", now).getTime(), now.getTime());
});

test("Wave 5 audit wiring (W5-C1, H1, H3, M1, M3, M4, L1, L2): streaming cap, signed notices, split-shipment sync, retention expiry & Stitch UI", () => {
  const route = read("src/app/api/webhooks/fulfillment/route.ts");
  assert.match(route, /readBodyCapped\(/);
  assert.equal(/arrayBuffer\(/.test(route), false, "W5-H1: must never use unbounded request.arrayBuffer()");
  assert.match(route, /status:\s*503/);

  const service = read("src/lib/fulfillment/fulfillmentService.ts");
  assert.match(service, /linkExpiryAfterClose/);
  assert.match(service, /closedAt: now/);
  assert.match(service, /WEBHOOK_IGNORED/);
  assert.match(service, /redactVendorPacketForStorage/);
  assert.match(service, /PARTIALLY_FULFILLED/);
  assert.match(service, /physicalItemIds\.every/);

  const actions = read("src/app/adm/admin/(panel)/orders/fulfillment/actions.ts");
  assert.match(actions, /signAdminNotice\(/);
  assert.match(actions, /z\.strictObject\(/);

  const page = read("src/app/adm/admin/(panel)/orders/fulfillment/page.tsx");
  assert.match(page, /readAdminNotice\(/);
  assert.equal(/font-title-/.test(page), false, "W5-L1: must use valid Stitch typography tokens");
  assert.equal(/\[#[0-9a-fA-F]{3,8}\]/.test(page), false);
  assert.equal(/style=\{\{/.test(page), false);
});
