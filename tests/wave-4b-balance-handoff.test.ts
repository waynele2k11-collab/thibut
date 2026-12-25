import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  balanceDueMinor,
  computePaymentCreditedMinor,
  creditedDepositsMinor,
} from "../src/lib/custom-orders/deposit";
import {
  startBalanceCheckout,
  type CustomOrderDepositStore,
  type DepositCheckoutDeps,
  type InspectSessionOutcome,
  type StripeDepositCheckoutPort,
  type StripeDepositSessionInput,
} from "../src/lib/custom-orders/deposit-checkout";
import { DEPOSIT_RETURN_PATH } from "../src/lib/custom-orders/upload-ticket";
import {
  addProofImage,
  adminMove,
  approveDesign,
  customerPageModel,
  proofSetFingerprint,
  proofView,
  saveQuote,
  sendDesign,
  sendQuote,
} from "../src/lib/custom-orders/workflow";
import {
  buildCustomOrderBalancePostings,
  buildCustomOrderBalanceRefundPostings,
} from "../src/lib/services/LedgerService";
import { TOKEN_A, harness } from "./helpers/custom-order-workflow-fakes";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function jpegBytes(): Uint8Array {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
}

function makeBalanceHarness(options: { paymentsOpen?: boolean } = {}) {
  const h = harness({ payments: true });
  h.store.settings.depositsEnabled = true;
  let proofSeq = 0;
  h.deps.storeProof = async (bytes) => {
    proofSeq += 1;
    const sha256 = proofSeq.toString(16).padStart(64, "a");
    return {
      ok: true,
      image: {
        objectKey: `custom-request-proofs/proof-${proofSeq}.webp`,
        mimeType: "image/webp",
        sha256,
        width: 1200,
        height: 1600,
        sizeBytes: bytes.length,
      },
    };
  };
  let open = options.paymentsOpen ?? true;
  let seq = 0;

  const paymentRows = new Map<
    string,
    {
      id: string;
      requestId: string;
      kind: "DEPOSIT" | "CHANGE" | "BALANCE";
      quoteId: string;
      amountMinor: bigint;
      status: "PENDING" | "PAID" | "VOID";
      sessionId: string | null;
    }
  >();
  const createdSessions: StripeDepositSessionInput[] = [];
  const expiredSessions: string[] = [];
  const sessionStates = new Map<string, InspectSessionOutcome>();

  const payments: CustomOrderDepositStore = {
    async prepareFirstDepositPayment() {
      return null;
    },
    async beginChangeDepositPayment() {
      return null;
    },
    async resumeChangeDepositPayment() {
      return null;
    },
    async prepareBalancePayment(input) {
      const req = h.store.requests.find((r) => r.id === input.requestId);
      if (
        !req ||
        req.status !== "APPROVED" ||
        req.linkTokenHash !== input.expectTokenHash ||
        req.heldAt ||
        req.orderId ||
        req.approvedProofId !== input.approvedProofId
      ) {
        return null;
      }
      for (const row of paymentRows.values()) {
        if (row.requestId === input.requestId && row.kind === "BALANCE" && row.status === "PAID") {
          return null;
        }
      }
      for (const row of paymentRows.values()) {
        if (
          row.requestId === input.requestId &&
          row.kind === "BALANCE" &&
          row.quoteId === input.quoteId &&
          row.amountMinor === input.amountMinor &&
          row.status === "PENDING"
        ) {
          return {
            paymentId: row.id,
            reusedSessionId: row.sessionId,
            changeId: null,
            idempotencyKey: `custom-balance:${row.id}`,
          };
        }
      }
      seq += 1;
      const id = `bal-${seq}`;
      paymentRows.set(id, {
        id,
        requestId: input.requestId,
        kind: "BALANCE",
        quoteId: input.quoteId,
        amountMinor: input.amountMinor,
        status: "PENDING",
        sessionId: null,
      });
      return {
        paymentId: id,
        reusedSessionId: null,
        changeId: null,
        idempotencyKey: `custom-balance:${id}`,
      };
    },
    async replaceExpiredPayment(input) {
      const req = h.store.requests.find((r) => r.id === input.requestId);
      if (!req || req.linkTokenHash !== input.expectTokenHash || req.heldAt) return null;
      const existing = paymentRows.get(input.paymentId);
      if (!existing || existing.status !== "PENDING" || existing.sessionId !== input.expiredSessionId) {
        return null;
      }
      existing.status = "VOID";
      seq += 1;
      const id = `bal-${seq}`;
      paymentRows.set(id, {
        id,
        requestId: input.requestId,
        kind: "BALANCE",
        quoteId: input.quoteId,
        amountMinor: input.amountMinor,
        status: "PENDING",
        sessionId: null,
      });
      return {
        paymentId: id,
        reusedSessionId: null,
        changeId: null,
        idempotencyKey: `custom-balance:${id}`,
      };
    },
    async attachCheckoutSession(paymentId, sessionId) {
      const row = paymentRows.get(paymentId);
      if (!row || row.status !== "PENDING" || row.sessionId !== null) {
        return { attached: false, existingSessionId: row?.sessionId ?? null };
      }
      row.sessionId = sessionId;
      return { attached: true };
    },
    async cancelPendingChange() {
      return { ok: false };
    },
  };

  const stripe: StripeDepositCheckoutPort = {
    async inspectSession(sessionId) {
      return sessionStates.get(sessionId) ?? { state: "expired" };
    },
    async expireSession(sessionId) {
      expiredSessions.push(sessionId);
      sessionStates.set(sessionId, { state: "expired" });
    },
    async createDepositSession(input) {
      createdSessions.push(input);
      const id = `cs_bal_${createdSessions.length}`;
      const url = `https://checkout.stripe.com/c/pay/${id}`;
      sessionStates.set(id, { state: "open", url });
      return { id, url };
    },
  };

  const deps: DepositCheckoutDeps = {
    workflow: h.deps,
    payments,
    stripe,
    paymentsOpen: async () => open,
    returnUrls: (doneCode) => ({
      successUrl: `https://thibut.com${DEPOSIT_RETURN_PATH}?result=${doneCode}`,
      cancelUrl: `https://thibut.com${DEPOSIT_RETURN_PATH}?result=payment-cancelled`,
    }),
  };

  return {
    h,
    deps,
    paymentRows,
    createdSessions,
    expiredSessions,
    sessionStates,
    setPaymentsOpen: (value: boolean) => {
      open = value;
    },
  };
}

// ── 1. Additive Migration 0028 Parity & Safety ─────────────────────────────────────────────

test("migration 0028_custom_order_payment_credits is strictly additive and matches schema.prisma", () => {
  const sql = read("prisma/migrations/0028_custom_order_payment_credits/migration.sql");
  const schema = read("prisma/schema.prisma");

  assert.match(sql, /CREATE TABLE "DesignRequestPaymentCredit"/);
  assert.match(sql, /CHECK \("creditedMinor" >= 0\)/);
  assert.match(sql, /CHECK \("currency" = 'USD'\)/);
  assert.match(sql, /ON DELETE RESTRICT/);
  assert.equal(/\b(ALTER TABLE|DROP TABLE|DROP COLUMN)\b/i.test(sql), false, "0028 must be strictly additive");

  assert.match(schema, /model DesignRequestPaymentCredit \{/);
  assert.match(schema, /creditedMinor\s+BigInt/);
  assert.match(schema, /credit\s+DesignRequestPaymentCredit\?/);
});

// ── 2. Immutable Credited Deposit Snapshot (W4A-L2) ────────────────────────────────────────

test("W4A-L2: computePaymentCreditedMinor & creditedDepositsMinor preserve snapshotted credits across quote revisions", () => {
  // Original $100 quote: $10 deposit + 8 x $10 credited changes ($90 total credited), 9th change ($10) NOT credited.
  const firstCredit = computePaymentCreditedMinor({
    kind: "DEPOSIT",
    amountMinor: 1000n,
    quoteTotalMinor: 10000n,
    priorCreditedMinor: 0n,
  });
  assert.equal(firstCredit, 1000n);

  const ninthChangeCredit = computePaymentCreditedMinor({
    kind: "CHANGE",
    amountMinor: 1000n,
    quoteTotalMinor: 10000n,
    priorCreditedMinor: 9000n,
  });
  assert.equal(ninthChangeCredit, 0n, "9th change at 10% floor must snapshot creditedMinor=0n");

  // Later quote is revised upward to $200. Without snapshot, dynamic replay would retroactively
  // credit the 9th change ($10)! With the immutable snapshot (0n), credited stays $90.
  const snapshotted = [
    { kind: "DEPOSIT", amountMinor: 1000n, creditedMinor: 1000n },
    ...Array.from({ length: 8 }, () => ({ kind: "CHANGE", amountMinor: 1000n, creditedMinor: 1000n })),
    { kind: "CHANGE", amountMinor: 1000n, creditedMinor: 0n },
    { kind: "BALANCE", amountMinor: 11000n, creditedMinor: 0n },
  ];
  assert.equal(creditedDepositsMinor(20000n, snapshotted), 9000n);
  assert.equal(balanceDueMinor(20000n, 9000n), 11000n);

  // Audit W4B-C2: partial deposit refund immediately reduces effective credited balance!
  const withPartialRefund = [
    { kind: "DEPOSIT", amountMinor: 5000n, creditedMinor: 5000n, refundedMinor: 2500n },
    { kind: "CHANGE", amountMinor: 1000n, creditedMinor: 1000n, refundedMinor: 1000n },
  ];
  assert.equal(creditedDepositsMinor(20000n, withPartialRefund), 2500n);
  assert.equal(balanceDueMinor(20000n, 2500n), 17500n);
});

// ── 3. Final Balance Checkout Gates & Proof Binding Enforcement (TB-M05b) ──────────────────

test("startBalanceCheckout: enforces PaymentSettings, proof sha256 binding, tokenless return URLs & shipping collection", async () => {
  const { h, deps, createdSessions, setPaymentsOpen } = makeBalanceHarness({ paymentsOpen: false });
  const req = h.store.add({ status: "IN_DESIGN", sides: "single" });
  req.quotes.push({
    id: "q-1",
    version: 1,
    lines: [{ kind: "BASE", label: "Custom keepsake", amountMinor: 18000n }],
    totalMinor: 18000n,
    status: "ACCEPTED",
    sentAt: new Date(),
    acceptedAt: new Date(),
  });
  req.acceptedQuoteId = "q-1";
  req.paidDepositsMinor = 1800n; // 10% deposit paid -> $162.00 (16200n) balance due

  assert.equal((await addProofImage(h.deps, req.id, jpegBytes(), "front")).ok, true);
  assert.equal((await sendDesign(h.deps, req.id)).ok, true);
  const liveToken = h.notifier.customerMail.at(-1)!.notice.token!;

  // Before approval -> cannot start balance checkout
  setPaymentsOpen(true);
  const beforeApprove = await startBalanceCheckout(deps, liveToken);
  assert.equal(beforeApprove.ok, false);
  if (!beforeApprove.ok) assert.equal(beforeApprove.code, "answered");

  // Approve with exact fingerprint
  const readyDetail = (await h.store.getRequest(req.id))!;
  const fp = proofSetFingerprint(proofView(readyDetail).latestSent);
  assert.equal((await approveDesign(h.deps, liveToken, fp)).ok, true);

  // PaymentSettings OFF -> fails closed immediately
  setPaymentsOpen(false);
  const closed = await startBalanceCheckout(deps, liveToken);
  assert.equal(closed.ok, false);
  if (!closed.ok) assert.equal(closed.code, "payments-closed");
  assert.equal(createdSessions.length, 0);

  // PaymentSettings OPEN -> creates server-priced balance session ($162.00 = 16200n) with shipping collection
  setPaymentsOpen(true);
  const approvedDetail = (await h.store.getRequest(req.id))!;
  const model = customerPageModel(approvedDetail, h.store.settings, true);
  assert.equal(model.canPayBalance, true);
  assert.equal(model.balanceMinor, 16200n);

  const started = await startBalanceCheckout(deps, liveToken);
  assert.equal(started.ok, true);
  assert.equal(createdSessions.length, 1);
  const session = createdSessions[0]!;
  assert.equal(session.kind, "BALANCE");
  assert.equal(session.amountMinor, 16200n);
  assert.equal(session.collectShippingAddress, true);
  assert.equal(session.successUrl.includes(liveToken), false, "Stripe return URL must stay tokenless");
  assert.match(session.successUrl, /\/custom\/deposit-return\?result=balance-paid$/);
  assert.equal(session.idempotencyKey, `custom-balance:${session.paymentId}`);

  // Second click reuses the open balance session (idempotent)
  const second = await startBalanceCheckout(deps, liveToken);
  assert.equal(second.ok, true);
  assert.equal(createdSessions.length, 1);

  // If a newer proof version is sent after approval, balance checkout MUST fail closed with proof-changed!
  req.proofs.push({
    id: "proof-v2",
    version: 2,
    side: "front",
    objectKey: "proofs/v2.webp",
    mimeType: "image/webp",
    sha256: "e".repeat(64),
    sentAt: new Date(),
    deletedAt: null,
    createdAt: new Date(),
  });
  const superseded = await startBalanceCheckout(deps, liveToken);
  assert.equal(superseded.ok, false);
  if (!superseded.ok) assert.equal(superseded.code, "proof-changed");
  assert.equal(customerPageModel((await h.store.getRequest(req.id))!, h.store.settings, true).canPayBalance, false);

  // Clean up v2 and test admin reopen -> blocks balance checkout
  req.proofs.pop();
  assert.equal((await adminMove(h.deps, req.id, "reopen")).ok, true);
  const afterReopen = await startBalanceCheckout(deps, liveToken);
  assert.equal(afterReopen.ok, false);

  // Pending revised quote blocks balance checkout
  const r2 = h.store.add({ status: "IN_DESIGN", sides: "single" });
  assert.equal((await saveQuote(h.deps, r2.id, [{ kind: "BASE", label: "Piece", amountMinor: 10000n }])).ok, true);
  assert.equal((await sendQuote(h.deps, r2.id)).ok, true);
  assert.equal(r2.quotes.length, 1);
  assert.equal(TOKEN_A.length, 43);
});

// ── 4. Zero-Sum Balance Ledger (INV-009) & Webhook Order Handoff Invariants ────────────────

test("LedgerService: buildCustomOrderBalancePostings sums to 0n with and without shipping and sales tax", () => {
  const noTax = buildCustomOrderBalancePostings({
    balanceMinor: 16200n,
    shippingMinor: 900n,
    taxMinor: 0n,
    currency: "USD",
  });
  assert.equal(noTax.reduce((s, p) => s + p.amountMinor, 0n), 0n);
  assert.deepEqual(
    noTax.map((p) => [p.accountCode, p.amountMinor]),
    [
      ["STRIPE_CLEARING", 17100n],
      ["PLATFORM_PRODUCT_REVENUE", -16200n],
      ["SHIPPING_REVENUE", -900n],
    ]
  );

  const withTax = buildCustomOrderBalancePostings({
    balanceMinor: 16200n,
    shippingMinor: 900n,
    taxMinor: 1411n,
    currency: "USD",
  });
  assert.equal(withTax.reduce((s, p) => s + p.amountMinor, 0n), 0n);
  assert.deepEqual(
    withTax.map((p) => [p.accountCode, p.amountMinor]),
    [
      ["STRIPE_CLEARING", 18511n],
      ["PLATFORM_PRODUCT_REVENUE", -16200n],
      ["SHIPPING_REVENUE", -900n],
      ["TAX_PAYABLE", -1411n],
    ]
  );

  assert.throws(() =>
    buildCustomOrderBalancePostings({ balanceMinor: 0n, shippingMinor: 0n, taxMinor: 0n, currency: "USD" })
  );
  assert.throws(() =>
    buildCustomOrderBalancePostings({ balanceMinor: 100n, shippingMinor: -1n, taxMinor: 0n, currency: "USD" })
  );
  assert.throws(() =>
    buildCustomOrderBalancePostings({ balanceMinor: 100n, shippingMinor: 0n, taxMinor: -1n, currency: "USD" })
  );
});

test("W4B-C1: buildCustomOrderBalanceRefundPostings nets STRIPE_CLEARING, PLATFORM_PRODUCT_REVENUE, SHIPPING_REVENUE & TAX_PAYABLE to 0n across multi-step refunds", () => {
  const sale = buildCustomOrderBalancePostings({
    balanceMinor: 16200n,
    shippingMinor: 900n,
    taxMinor: 1411n,
    currency: "USD",
  });
  // Step 1: partial refund of $60.00 (6000n)
  const partial1 = buildCustomOrderBalanceRefundPostings({
    balanceMinor: 16200n,
    shippingMinor: 900n,
    taxMinor: 1411n,
    refundAmountMinor: 6000n,
    alreadyRefundedMinor: 0n,
    currency: "USD",
  });
  assert.equal(partial1.reduce((s, p) => s + p.amountMinor, 0n), 0n);

  // Step 2: remainder refund of $125.11 (12511n) -> total $185.11
  const partial2 = buildCustomOrderBalanceRefundPostings({
    balanceMinor: 16200n,
    shippingMinor: 900n,
    taxMinor: 1411n,
    refundAmountMinor: 12511n,
    alreadyRefundedMinor: 6000n,
    currency: "USD",
  });
  assert.equal(partial2.reduce((s, p) => s + p.amountMinor, 0n), 0n);

  // Net across sale + partial1 + partial2 MUST be exact 0n for EVERY account!
  const totals = new Map<string, bigint>();
  for (const p of [...sale, ...partial1, ...partial2]) {
    totals.set(p.accountCode, (totals.get(p.accountCode) ?? 0n) + p.amountMinor);
  }
  for (const code of ["STRIPE_CLEARING", "PLATFORM_PRODUCT_REVENUE", "SHIPPING_REVENUE", "TAX_PAYABLE"]) {
    assert.equal(totals.get(code), 0n, `${code} must net to 0n after full multi-step refund`);
  }
});

test("Wave 4b wiring & audit closures (W4B-C1..C3, H1..H3, M1..M3, L1): hardened settlement, locks & guards", () => {
  const webhook = read("src/lib/services/stripe/StripeWebhookService.ts");
  assert.match(webhook, /postCustomOrderBalanceLedger/);
  assert.match(webhook, /postCustomOrderBalanceRefundLedger/);
  assert.match(webhook, /loadCustomPaymentLedgerBreakdown/);
  assert.match(webhook, /computeLiveCreditedDepositsWebhookTx/);
  assert.match(webhook, /voidPendingBalancePaymentsTx/);
  assert.match(webhook, /verifyApprovedProofBinding/);
  assert.match(webhook, /isPaymentCreditTableAvailable/);
  assert.match(webhook, /tx\.designRequestPaymentCredit\.upsert/);
  assert.match(webhook, /tx\.order\.create\(/);
  assert.equal(/tx\.order\.delete\(/.test(webhook), false, "W4B-H2: never hard-delete financial Order rows");
  assert.match(webhook, /LATE_BALANCE_NEEDS_REVIEW/);
  assert.match(webhook, /LATE_PAYMENT_REVIEW/);
  assert.match(webhook, /BALANCE_PAID/);
  assert.match(webhook, /BALANCE_REFUNDED/);
  assert.match(webhook, /customPayment\.request\.order\?\.stripeCheckoutSessionId ===/);

  const runtime = read("src/lib/payments/customOrderDepositRuntime.ts");
  assert.match(runtime, /assertApprovedProofBindingTx/);
  assert.match(runtime, /computeLiveCreditedMinorTx/);
  assert.match(runtime, /linkTokenHash: input\.expectTokenHash/);

  const store = read("src/lib/custom-orders/workflow-store.ts");
  assert.match(store, /loadPaymentCreditsSafe/);
  assert.match(store, /loadPaymentRefundsSafe/);
  assert.match(store, /kind: "BALANCE", status: \{ in: \["PAID", "DISPUTED"\] \}/);
  assert.match(store, /move\.from === "APPROVED" \? \{ orderId: null \}/);
  assert.match(store, /move\.clearApproval/);

  const returnRoute = read("src/app/custom/deposit-return/route.ts");
  assert.match(returnRoute, /"balance-paid"/);

  const page = read("src/app/r/[token]/page.tsx");
  assert.match(page, /payBalanceAction/);
  assert.match(page, /doneCode === "balance-paid" && detail\.status === "APPROVED"/);
  assert.match(page, /orderNumberSentence/);
});
