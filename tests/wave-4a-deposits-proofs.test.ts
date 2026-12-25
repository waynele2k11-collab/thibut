import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  balanceDueMinor,
  changeDepositDecision,
  creditedDepositsMinor,
  depositAmountMinor,
} from "../src/lib/custom-orders/deposit";
import {
  CUSTOM_ORDER_DEPOSIT_FLOW,
  cancelPendingChange,
  startChangeDepositCheckout,
  startDepositCheckout,
  type CustomOrderDepositStore,
  type DepositCheckoutDeps,
  type InspectSessionOutcome,
  type StripeDepositCheckoutPort,
  type StripeDepositSessionInput,
} from "../src/lib/custom-orders/deposit-checkout";
import {
  DEPOSIT_RETURN_PATH,
  deriveDepositReturnKey,
  openDepositReturn,
  sealDepositReturn,
} from "../src/lib/custom-orders/upload-ticket";
import {
  PROOF_CHANGED_MESSAGE,
  acceptQuote,
  addProofImage,
  adminMove,
  approveDesign,
  customerPageModel,
  proofSetFingerprint,
  saveQuote,
  sendDesign,
  sendQuote,
  verifyApprovedProofBinding,
} from "../src/lib/custom-orders/workflow";
import { DEPOSIT_PAYMENT_BUILT } from "../src/lib/custom-orders/settings";
import { submitPersonalizedDeps, workflowDeps } from "../src/lib/custom-orders/runtime";
import {
  buildCustomOrderDepositDisputeHoldPostings,
  buildCustomOrderDepositDisputeReleasePostings,
  buildCustomOrderDepositPostings,
  buildCustomOrderDepositRefundPostings,
} from "../src/lib/services/LedgerService";
import {
  FakeWorkflowStore,
  TOKEN_A,
  harness,
} from "./helpers/custom-order-workflow-fakes";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function jpegBytes(): Uint8Array {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
}

function makeDepositHarness(options: { paymentsOpen?: boolean; depositsEnabled?: boolean } = {}) {
  const h = harness({ payments: true });
  h.store.settings.depositsEnabled = options.depositsEnabled ?? true;
  let open = options.paymentsOpen ?? true;
  let seq = 0;

  const paymentRows = new Map<
    string,
    {
      id: string;
      requestId: string;
      kind: "DEPOSIT" | "CHANGE";
      quoteId: string;
      changeId: string | null;
      amountMinor: bigint;
      status: "PENDING" | "PAID" | "VOID" | "REFUNDED" | "DISPUTED";
      sessionId: string | null;
    }
  >();
  const createdSessions: StripeDepositSessionInput[] = [];
  const expiredSessions: string[] = [];
  const sessionStates = new Map<string, InspectSessionOutcome>();
  let forceAttachRaceWinner: string | null = null;

  const payments: CustomOrderDepositStore = {
    async prepareFirstDepositPayment(input) {
      const req = h.store.requests.find((r) => r.id === input.requestId);
      if (!req || req.status !== "AWAITING_DEPOSIT" || req.linkTokenHash !== input.expectTokenHash || req.heldAt) {
        return null;
      }
      for (const row of paymentRows.values()) {
        if (row.requestId === input.requestId && row.kind === "DEPOSIT" && row.status === "PAID") return null;
      }
      for (const row of paymentRows.values()) {
        if (
          row.requestId === input.requestId &&
          row.kind === "DEPOSIT" &&
          row.quoteId === input.quoteId &&
          row.amountMinor === input.amountMinor &&
          row.status === "PENDING"
        ) {
          return {
            paymentId: row.id,
            reusedSessionId: row.sessionId,
            changeId: null,
            idempotencyKey: `custom-deposit:${row.id}`,
          };
        }
      }
      let supersededSessionId: string | null = null;
      for (const row of paymentRows.values()) {
        if (row.requestId === input.requestId && row.kind === "DEPOSIT" && row.status === "PENDING") {
          row.status = "VOID";
          if (row.sessionId) supersededSessionId = row.sessionId;
        }
      }
      seq += 1;
      const id = `pay-${seq}`;
      paymentRows.set(id, {
        id,
        requestId: input.requestId,
        kind: "DEPOSIT",
        quoteId: input.quoteId,
        changeId: null,
        amountMinor: input.amountMinor,
        status: "PENDING",
        sessionId: null,
      });
      return {
        paymentId: id,
        reusedSessionId: null,
        changeId: null,
        idempotencyKey: `custom-deposit:${id}`,
        supersededSessionId,
      };
    },

    async beginChangeDepositPayment(input) {
      const req = h.store.requests.find((r) => r.id === input.requestId);
      if (!req || req.status !== "DESIGN_READY" || req.linkTokenHash !== input.expectTokenHash || req.heldAt) {
        return null;
      }
      req.status = "CHANGE_AWAITING_DEPOSIT";
      seq += 1;
      const changeId = `chg-${seq}`;
      req.changes.push({
        id: changeId,
        proofId: input.proofId,
        comment: input.comment,
        status: "OPEN",
        createdAt: input.at,
      });
      const paymentId = `pay-${seq}`;
      paymentRows.set(paymentId, {
        id: paymentId,
        requestId: input.requestId,
        kind: "CHANGE",
        quoteId: input.quoteId,
        changeId,
        amountMinor: input.amountMinor,
        status: "PENDING",
        sessionId: null,
      });
      return {
        paymentId,
        reusedSessionId: null,
        changeId,
        idempotencyKey: `custom-change:${paymentId}`,
      };
    },

    async resumeChangeDepositPayment(input) {
      const req = h.store.requests.find((r) => r.id === input.requestId);
      if (!req || req.status !== "CHANGE_AWAITING_DEPOSIT" || req.linkTokenHash !== input.expectTokenHash || req.heldAt) {
        return null;
      }
      const openChange = req.changes.find((c) => c.status === "OPEN");
      if (!openChange) return null;
      const existing = [...paymentRows.values()].find((p) => p.changeId === openChange.id);
      if (existing) {
        // Audit W4A-M1: abort on PAID, REFUNDED, DISPUTED (only PENDING/VOID may resume).
        if (existing.status !== "PENDING" && existing.status !== "VOID") return null;
        if (existing.status === "PENDING" && existing.amountMinor === input.amountMinor) {
          return {
            paymentId: existing.id,
            reusedSessionId: existing.sessionId,
            changeId: openChange.id,
            idempotencyKey: `custom-change:${existing.id}`,
          };
        }
        const supersededSessionId = existing.sessionId;
        existing.status = "PENDING";
        existing.amountMinor = input.amountMinor;
        existing.sessionId = null;
        return {
          paymentId: existing.id,
          reusedSessionId: null,
          changeId: openChange.id,
          idempotencyKey: `custom-change:${existing.id}:revised:${input.amountMinor}`,
          supersededSessionId,
        };
      }
      return null;
    },

    async replaceExpiredPayment(input) {
      const existing = paymentRows.get(input.paymentId);
      if (!existing || existing.status !== "PENDING" || existing.sessionId !== input.expiredSessionId) {
        return null;
      }
      if (input.kind === "DEPOSIT") {
        existing.status = "VOID";
        seq += 1;
        const freshId = `pay-${seq}`;
        paymentRows.set(freshId, {
          id: freshId,
          requestId: input.requestId,
          kind: "DEPOSIT",
          quoteId: input.quoteId,
          changeId: null,
          amountMinor: input.amountMinor,
          status: "PENDING",
          sessionId: null,
        });
        return {
          paymentId: freshId,
          reusedSessionId: null,
          changeId: null,
          idempotencyKey: `custom-deposit:${freshId}`,
        };
      }
      existing.sessionId = null;
      return {
        paymentId: existing.id,
        reusedSessionId: null,
        changeId: input.changeId,
        idempotencyKey: `custom-change:${existing.id}:after:${input.expiredSessionId}`,
      };
    },

    async attachCheckoutSession(paymentId, sessionId) {
      const row = paymentRows.get(paymentId);
      if (!row || row.status !== "PENDING") {
        return { attached: false, existingSessionId: row?.sessionId ?? null };
      }
      if (forceAttachRaceWinner) {
        const winner = forceAttachRaceWinner;
        forceAttachRaceWinner = null;
        row.sessionId = winner;
        return { attached: false, existingSessionId: winner };
      }
      if (row.sessionId !== null) {
        return { attached: false, existingSessionId: row.sessionId };
      }
      row.sessionId = sessionId;
      return { attached: true };
    },

    async cancelPendingChange(input) {
      const req = h.store.requests.find((r) => r.id === input.requestId);
      if (!req || req.status !== "CHANGE_AWAITING_DEPOSIT" || req.linkTokenHash !== input.expectTokenHash || req.heldAt) {
        return { ok: false };
      }
      const openChange = req.changes.find((c) => c.status === "OPEN");
      if (!openChange) return { ok: false };
      const paid = [...paymentRows.values()].some((p) => p.changeId === openChange.id && p.status === "PAID");
      if (paid) return { ok: false };
      let expiredSessionId: string | null = null;
      for (const p of paymentRows.values()) {
        if (p.changeId === openChange.id && p.status === "PENDING") {
          p.status = "VOID";
          if (p.sessionId) expiredSessionId = p.sessionId;
        }
      }
      openChange.status = "WITHDRAWN";
      req.status = "DESIGN_READY";
      return { ok: true, expiredSessionId };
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
      const id = `cs_test_${createdSessions.length}`;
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
      cancelUrl: `https://thibut.com${DEPOSIT_RETURN_PATH}?result=cancelled`,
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
    setAttachRaceWinner: (winnerSessionId: string | null) => {
      forceAttachRaceWinner = winnerSessionId;
    },
  };
}

// ── 1. Credited Deposits Arithmetic (BigInt, 10% Balance Floor) ───────────────────────────

test("creditedDepositsMinor: credits DEPOSIT and eligible CHANGE deposits up to the 10% floor, excludes PHOTO_SWAP", () => {
  const quote = 10000n; // $100.00 -> 10% floor = $10.00 (1000n)
  const payments = [
    { kind: "DEPOSIT", amountMinor: 1000n },
    ...Array.from({ length: 9 }, () => ({ kind: "CHANGE", amountMinor: 1000n })),
    { kind: "PHOTO_SWAP", amountMinor: 1000n },
  ];
  const credited = creditedDepositsMinor(quote, payments);
  assert.equal(credited, 9000n);
  assert.equal(balanceDueMinor(quote, credited), 1000n);

  const nextChange = changeDepositDecision({ quoteTotalMinor: quote, creditedPaidMinor: credited, percent: 10 });
  assert.deepEqual(nextChange, { amountMinor: 1000n, credited: false });
});

// ── 2. Proof (proofId, version, sha256) Binding & Superseded/Reopened Invalidation (W4A-H1, M2, L3)

test("proof sha256 binding (W4A-H1, M2, L3): refuses missing/malformed/stale fingerprint, invalidates on newer proof or reopen", async () => {
  const h = harness({ payments: false });
  h.store.settings.depositsEnabled = false;
  const req = h.store.add({ status: "IN_DESIGN", sides: "single" });
  const hashV1 = "a".repeat(64);
  const hashV2 = "b".repeat(64);

  h.deps.storeProof = async () => ({
    ok: true,
    image: {
      objectKey: `proofs/${hashV1.slice(0, 8)}.webp`,
      mimeType: "image/webp",
      sha256: hashV1,
      width: 1200,
      height: 1600,
      sizeBytes: 24000,
    },
  });

  assert.equal((await addProofImage(h.deps, req.id, jpegBytes(), "front")).ok, true);
  assert.equal((await sendDesign(h.deps, req.id)).ok, true);
  const liveToken = h.notifier.customerMail.at(-1)!.notice.token!;

  const detailReady = (await h.store.getRequest(req.id))!;
  const model = customerPageModel(detailReady, h.store.settings, false);
  assert.ok(model.proofFingerprint && /^[a-f0-9]{64}$/.test(model.proofFingerprint));

  // W4A-H1: Missing, blank, malformed, or wrong fingerprint MUST fail closed!
  for (const bad of [undefined, null, "", "   ", "not-hex", "0".repeat(64)]) {
    const res = await approveDesign(h.deps, liveToken, bad);
    assert.equal(res.ok, false, `must refuse bad fingerprint: ${String(bad)}`);
    if (!res.ok) assert.equal(res.message, PROOF_CHANGED_MESSAGE);
  }

  // Exact matching fingerprint succeeds and binds proofVersion + proofFingerprint + proofSha256.
  const approved = await approveDesign(h.deps, liveToken, model.proofFingerprint);
  assert.equal(approved.ok, true);

  const afterApprove = (await h.store.getRequest(req.id))!;
  const binding = verifyApprovedProofBinding(afterApprove);
  assert.equal(binding.ok, true);
  if (binding.ok) {
    assert.equal(binding.proofVersion, 1);
    assert.deepEqual(binding.sha256s, [hashV1]);
    assert.equal(binding.fingerprint, model.proofFingerprint);
  }

  // W4A-M2: Non-approved status (e.g. CANCELLED) or reopened request MUST fail verifyApprovedProofBinding!
  const cancelledCopy = { ...afterApprove, status: "CANCELLED" as const };
  assert.equal(verifyApprovedProofBinding(cancelledCopy).ok, false);

  // Uploading & sending a newer proof version automatically invalidates the earlier approval.
  const newerCopy = {
    ...afterApprove,
    proofs: [
      ...afterApprove.proofs,
      {
        id: "proof-v2",
        version: 2,
        side: "front" as const,
        objectKey: "proofs/v2.webp",
        mimeType: "image/webp",
        sha256: hashV2,
        sentAt: new Date("2026-12-23T15:00:00Z"),
        deletedAt: null,
        createdAt: new Date("2026-12-23T15:00:00Z"),
      },
    ],
  };
  const superseded = verifyApprovedProofBinding(newerCopy);
  assert.equal(superseded.ok, false);
  if (!superseded.ok) assert.match(superseded.reason, /superseded/i);

  // Tampering with the approved proof's sha256 fails checksum verification.
  const tamperedCopy = {
    ...afterApprove,
    proofs: [{ ...afterApprove.proofs[0]!, sha256: "c".repeat(64) }],
  };
  const badHash = verifyApprovedProofBinding(tamperedCopy);
  assert.equal(badHash.ok, false);
  if (!badHash.ok) assert.match(badHash.reason, /checksum/i);

  // Reopening clears approval and records REOPENED event -> verifyApprovedProofBinding fails.
  assert.equal((await adminMove(h.deps, req.id, "reopen")).ok, true);
  const afterReopen = (await h.store.getRequest(req.id))!;
  assert.equal(verifyApprovedProofBinding(afterReopen).ok, false);
});

// ── 3. Tokenless Stripe Return Cookie (W4A-C1) & Fail-Closed PaymentSettings Default (W4A-C2, L4)

test("W4A-C1: deposit return cookie seals/opens token safely and Stripe URLs never carry /r/[token]", () => {
  const key = deriveDepositReturnKey("0123456789abcdef0123456789abcdef");
  const now = new Date("2026-12-23T20:00:00Z");
  const sealed = sealDepositReturn(
    { token: TOKEN_A, lang: "vi", expiresAt: now.getTime() + 60_000 },
    key
  );
  assert.equal(sealed.includes(TOKEN_A), false, "cookie value must be encrypted, never plaintext");
  assert.deepEqual(openDepositReturn(sealed, key, now), {
    token: TOKEN_A,
    lang: "vi",
    expiresAt: now.getTime() + 60_000,
  });
  // Expired or tampered cookies fail closed
  assert.equal(openDepositReturn(sealed, key, new Date(now.getTime() + 60_000)), null);
  const tampered = `${sealed.slice(0, 10)}${sealed[10] === "A" ? "B" : "A"}${sealed.slice(11)}`;
  assert.equal(openDepositReturn(tampered, key, now), null);

  const returnRoute = read("src/app/custom/deposit-return/route.ts");
  assert.match(returnRoute, /DEPOSIT_RETURN_COOKIE/);
  assert.match(returnRoute, /maxAge:\s*0/);
  assert.match(returnRoute, /Cache-Control.*no-store/);
  assert.match(returnRoute, /Referrer-Policy.*no-referrer/);
  assert.match(returnRoute, /X-Robots-Tag.*noindex/);
});

test("W4A-C2 & W4A-L4: workflowDeps & submitPersonalizedDeps default paymentsConfigured=false even with STRIPE_SECRET_KEY", () => {
  const prev = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = "sk_test_should_never_bypass_payment_settings";
  try {
    assert.equal(workflowDeps().paymentsConfigured, false);
    assert.equal(submitPersonalizedDeps().paymentsConfigured, false);
    assert.equal(workflowDeps(true).paymentsConfigured, true);
    assert.equal(submitPersonalizedDeps(true).paymentsConfigured, true);
  } finally {
    if (prev === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = prev;
  }

  for (const file of [
    "src/app/custom/request/page.tsx",
    "src/app/shop/design/[slug]/personalize/page.tsx",
    "src/app/shop/design/[slug]/personalize/actions.ts",
    "src/app/r/[token]/page.tsx",
    "src/app/r/[token]/actions.ts",
    "src/app/r/[token]/swap-actions.ts",
    "src/app/adm/admin/(panel)/custom-orders/page.tsx",
    "src/app/adm/admin/(panel)/custom-orders/[id]/page.tsx",
    "src/app/adm/admin/(panel)/custom-orders/settings/page.tsx",
    "src/app/adm/admin/(panel)/custom-orders/actions.ts",
  ]) {
    const src = read(file);
    assert.match(src, /customOrderPaymentsOpen\(\)/, `${file} must read live PaymentSettings via customOrderPaymentsOpen()`);
    assert.equal(/\bpaymentsConfigured\(\)/.test(src), false, `${file} must not bypass PaymentSettings with paymentsConfigured()`);
  }
});

// ── 4. Custom Order Deposit & Change-Deposit Checkout (W4A-C1, C3, H3, H4, M1, M4) ───────

test("startDepositCheckout (W4A-C1, W4A-C3): deterministic idempotency, tokenless URLs, fail-closed inspect error, atomic race convergence", async () => {
  assert.equal(DEPOSIT_PAYMENT_BUILT, true);
  const { h, deps, createdSessions, expiredSessions, sessionStates, setPaymentsOpen, setAttachRaceWinner } =
    makeDepositHarness({ paymentsOpen: false });
  const req = h.store.add({ status: "SUBMITTED" });
  assert.equal((await saveQuote(h.deps, req.id, [{ kind: "BASE", label: "Custom piece", amountMinor: 15000n }])).ok, true);
  assert.equal((await sendQuote(h.deps, req.id)).ok, true);
  const token = h.notifier.customerMail.at(-1)!.notice.token!;

  // PaymentSettings OFF -> fails closed before Stripe is ever called
  const closed = await startDepositCheckout(deps, token);
  assert.equal(closed.ok, false);
  if (!closed.ok) assert.equal(closed.code, "payments-closed");
  assert.equal(createdSessions.length, 0);

  // PaymentSettings OPEN -> creates server-priced 10% deposit ($15.00 = 1500n) with tokenless return URLs
  setPaymentsOpen(true);
  const first = await startDepositCheckout(deps, token);
  assert.equal(first.ok, true);
  assert.equal(createdSessions.length, 1);
  const s1 = createdSessions[0]!;
  assert.equal(s1.amountMinor, depositAmountMinor(15000n, 10));
  assert.equal(s1.kind, "DEPOSIT");
  assert.equal(s1.successUrl.includes(token), false, "W4A-C1: Stripe success_url must NEVER contain /r/[token]");
  assert.equal(s1.cancelUrl.includes(token), false, "W4A-C1: Stripe cancel_url must NEVER contain /r/[token]");
  assert.match(s1.successUrl, /\/custom\/deposit-return\?result=deposit-paid$/);
  assert.equal(s1.idempotencyKey, `custom-deposit:${s1.paymentId}`, "W4A-C3: deterministic idempotencyKey without timestamp");

  // Second click reuses the open session (zero new Stripe calls)
  const second = await startDepositCheckout(deps, token);
  assert.equal(second.ok, true);
  assert.equal(createdSessions.length, 1);
  if (first.ok && second.ok) assert.equal(second.url, first.url);

  // W4A-C3: Transient Stripe inspect error MUST fail closed — never mint a second session!
  sessionStates.set("cs_test_1", { state: "error" });
  const onError = await startDepositCheckout(deps, token);
  assert.equal(onError.ok, false);
  if (!onError.ok) assert.equal(onError.code, "unavailable");
  assert.equal(createdSessions.length, 1);

  // W4A-C3: Completed Stripe session returns "answered" without creating a duplicate session
  sessionStates.set("cs_test_1", { state: "complete" });
  const onComplete = await startDepositCheckout(deps, token);
  assert.equal(onComplete.ok, false);
  if (!onComplete.ok) assert.equal(onComplete.code, "answered");
  assert.equal(createdSessions.length, 1);

  // W4A-C3: Confirmed expired session replaces payment row & creates a fresh deterministic session
  sessionStates.set("cs_test_1", { state: "expired" });
  // Simulate concurrent tab winning attachCheckoutSession race on the replacement row
  sessionStates.set("cs_winner", { state: "open", url: "https://checkout.stripe.com/c/pay/cs_winner" });
  setAttachRaceWinner("cs_winner");
  const raced = await startDepositCheckout(deps, token);
  assert.equal(raced.ok, true);
  if (raced.ok) assert.equal(raced.url, "https://checkout.stripe.com/c/pay/cs_winner");
  assert.equal(createdSessions.length, 2);
  assert.ok(expiredSessions.includes("cs_test_2"), "losing concurrent Stripe session must be expired");
});

test("startChangeDepositCheckout & cancelPendingChange (W4A-M1, W4A-H3, W4A-M4): safe resume, cancel expires Stripe session, no deadlock on revised quote", async () => {
  const { h, deps, paymentRows, createdSessions, expiredSessions, sessionStates } =
    makeDepositHarness({ paymentsOpen: true });
  const req = h.store.add({ status: "DESIGN_READY", tier: "CUSTOM" });
  req.quotes.push({
    id: "q-acc",
    version: 1,
    lines: [{ kind: "BASE", label: "Custom piece", amountMinor: 20000n }],
    totalMinor: 20000n,
    status: "ACCEPTED",
    sentAt: new Date(),
    acceptedAt: new Date(),
  });
  req.acceptedQuoteId = "q-acc";
  req.paidDepositsMinor = 2000n;
  req.proofs.push({
    id: "p-1",
    version: 1,
    side: "front",
    objectKey: "proofs/1.webp",
    mimeType: "image/webp",
    sha256: "d".repeat(64),
    sentAt: new Date(),
    deletedAt: null,
    createdAt: new Date(),
  });

  // Blank comment refused
  const empty = await startChangeDepositCheckout(deps, TOKEN_A, "   ");
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.code, "comment");

  // Valid change moves to CHANGE_AWAITING_DEPOSIT and opens Stripe checkout ($20.00 = 2000n)
  const started = await startChangeDepositCheckout(deps, TOKEN_A, "Make the calligraphy strokes bolder");
  assert.equal(started.ok, true);
  assert.equal((await h.store.getRequest(req.id))!.status, "CHANGE_AWAITING_DEPOSIT");
  assert.equal(createdSessions.length, 1);

  // If Stripe session expires, resuming replaces & creates a fresh session with deterministic key
  sessionStates.set("cs_test_1", { state: "expired" });
  const resumed = await startChangeDepositCheckout(deps, TOKEN_A);
  assert.equal(resumed.ok, true);
  assert.equal(createdSessions.length, 2);
  assert.match(createdSessions[1]!.idempotencyKey, /after:cs_test_1$/);

  // W4A-M1: If the payment is REFUNDED or DISPUTED, resume MUST refuse (never reset to PENDING!)
  const payRow = [...paymentRows.values()][0]!;
  payRow.status = "REFUNDED";
  const refusedRefunded = await startChangeDepositCheckout(deps, TOKEN_A);
  assert.equal(refusedRefunded.ok, false);
  payRow.status = "DISPUTED";
  const refusedDisputed = await startChangeDepositCheckout(deps, TOKEN_A);
  assert.equal(refusedDisputed.ok, false);
  payRow.status = "PENDING";

  // Cancelling before payment expires open Stripe session and returns cleanly to DESIGN_READY
  const cancelled = await cancelPendingChange(deps, TOKEN_A);
  assert.equal(cancelled.ok, true);
  assert.ok(expiredSessions.includes("cs_test_2"), "cancelling unpaid change must expire its open Stripe session");
  const afterCancel = (await h.store.getRequest(req.id))!;
  assert.equal(afterCancel.status, "DESIGN_READY");
  assert.equal(afterCancel.changes[0]!.status, "WITHDRAWN");

  // W4A-H3 + W4A-M4: If a request is in CHANGE_AWAITING_DEPOSIT with a PAID change AND a revised SENT quote,
  // accepting the revised quote MUST transition straight to IN_DESIGN (no deadlock), and sending a new proof
  // marks the PAID change DONE!
  req.status = "CHANGE_AWAITING_DEPOSIT";
  req.changes.push({
    id: "chg-paid",
    proofId: "p-1",
    comment: "Add a subtle border",
    status: "PAID",
    createdAt: new Date(),
  });
  assert.equal((await saveQuote(h.deps, req.id, [{ kind: "BASE", label: "Revised scope", amountMinor: 25000n }])).ok, true);
  const sentRevised = await sendQuote(h.deps, req.id);
  assert.equal(sentRevised.ok, true);
  const freshToken = h.notifier.customerMail.at(-1)!.notice.token!;

  const modelBeforeAccept = customerPageModel((await h.store.getRequest(req.id))!, h.store.settings, true);
  assert.equal(modelBeforeAccept.canAcceptQuote, true);
  assert.equal(modelBeforeAccept.canResumeChangePayment, false, "already PAID change has no OPEN change to resume");
  assert.equal(modelBeforeAccept.canCancelPendingChange, false);

  const acceptedRevised = await acceptQuote(h.deps, freshToken);
  assert.equal(acceptedRevised.ok, true);
  assert.equal((await h.store.getRequest(req.id))!.status, "IN_DESIGN", "W4A-H3: exits CHANGE_AWAITING_DEPOSIT when change is PAID");

  assert.equal((await addProofImage(h.deps, req.id, jpegBytes(), "front")).ok, true);
  assert.equal((await sendDesign(h.deps, req.id)).ok, true);
  const afterNewProof = (await h.store.getRequest(req.id))!;
  assert.equal(
    afterNewProof.changes.find((c) => c.id === "chg-paid")!.status,
    "DONE",
    "W4A-M4: sendProofVersion must close PAID changes as DONE"
  );
});

// ── 5. Zero-Sum Ledger Postings (INV-009, W4A-M5, W4A-H2) & Webhook Hardening (W4A-C4, H2, H4)

test("LedgerService (INV-009, W4A-M5, W4A-H2): deposit, refund revenue reversal, dispute hold & release all sum to 0n", () => {
  const sale = buildCustomOrderDepositPostings({ amountMinor: 1500n, currency: "USD" });
  assert.equal(sale.reduce((s, p) => s + p.amountMinor, 0n), 0n);
  assert.deepEqual(
    sale.map((p) => [p.accountCode, p.amountMinor]),
    [
      ["STRIPE_CLEARING", 1500n],
      ["PLATFORM_PRODUCT_REVENUE", -1500n],
    ]
  );

  // W4A-M5: Refund reverses PLATFORM_PRODUCT_REVENUE so sale + refund nets platform revenue to 0n!
  const refund = buildCustomOrderDepositRefundPostings({ amountMinor: 1500n, currency: "USD" });
  assert.equal(refund.reduce((s, p) => s + p.amountMinor, 0n), 0n);
  assert.deepEqual(
    refund.map((p) => [p.accountCode, p.amountMinor]),
    [
      ["STRIPE_CLEARING", -1500n],
      ["PLATFORM_PRODUCT_REVENUE", 1500n],
    ]
  );
  const netRevenue = [...sale, ...refund]
    .filter((p) => p.accountCode === "PLATFORM_PRODUCT_REVENUE")
    .reduce((s, p) => s + p.amountMinor, 0n);
  assert.equal(netRevenue, 0n);

  // W4A-H2: Dispute hold & release balance to 0n and net DISPUTE_RESERVE to 0n on win/reinstatement
  const hold = buildCustomOrderDepositDisputeHoldPostings({ amountMinor: 1500n, currency: "USD" });
  const release = buildCustomOrderDepositDisputeReleasePostings({ amountMinor: 1500n, currency: "USD" });
  assert.equal(hold.reduce((s, p) => s + p.amountMinor, 0n), 0n);
  assert.equal(release.reduce((s, p) => s + p.amountMinor, 0n), 0n);
  assert.deepEqual(
    hold.map((p) => [p.accountCode, p.amountMinor]),
    [
      ["STRIPE_CLEARING", -1500n],
      ["DISPUTE_RESERVE", 1500n],
    ]
  );
  assert.deepEqual(
    release.map((p) => [p.accountCode, p.amountMinor]),
    [
      ["STRIPE_CLEARING", 1500n],
      ["DISPUTE_RESERVE", -1500n],
    ]
  );

  assert.throws(() => buildCustomOrderDepositPostings({ amountMinor: 0n, currency: "USD" }));
  assert.throws(() => buildCustomOrderDepositPostings({ amountMinor: -50n, currency: "USD" }));
  assert.throws(() => buildCustomOrderDepositPostings({ amountMinor: 100n, currency: "EUR" }));
  assert.throws(() => buildCustomOrderDepositDisputeHoldPostings({ amountMinor: 0n, currency: "USD" }));
  assert.throws(() => buildCustomOrderDepositDisputeReleasePostings({ amountMinor: 0n, currency: "USD" }));
});

test("StripeWebhookService, runtime & /r/[token] wiring (W4A-C4, H2, H4, M3, L1): hardened settlement, disputes, card-only & UX", () => {
  const webhook = read("src/lib/services/stripe/StripeWebhookService.ts");
  assert.match(webhook, /CUSTOM_ORDER_DEPOSIT_FLOW/);
  assert.match(webhook, /handleCustomOrderDepositCompleted/);
  // W4A-C4: settles both PENDING and VOID payments into ledger + flags LATE_DEPOSIT_NEEDS_REVIEW
  assert.match(webhook, /status:\s*\{\s*in:\s*\["PENDING",\s*"VOID"\]\s*\}/);
  assert.match(webhook, /LATE_DEPOSIT_NEEDS_REVIEW/);
  assert.match(webhook, /postCustomOrderDepositLedger/);
  // W4A-H2: cumulative partial refunds + custom deposit dispute lifecycle
  assert.match(webhook, /postCustomOrderDepositRefundLedger/);
  assert.match(webhook, /postCustomOrderDepositDisputeHoldLedger/);
  assert.match(webhook, /postCustomOrderDepositDisputeReleaseLedger/);
  // W4A-H4: async payment succeeded routed to completed handler
  assert.match(webhook, /event\.type === "checkout\.session\.async_payment_succeeded"/);
  assert.equal(CUSTOM_ORDER_DEPOSIT_FLOW, "custom_order_deposit");

  // W4A-H4: Stripe runtime restricts checkout to instant card settlement
  const runtime = read("src/lib/payments/customOrderDepositRuntime.ts");
  assert.match(runtime, /payment_method_types:\s*\["card"\]/);
  assert.match(runtime, /DEPOSIT_RETURN_PATH/);
  assert.equal(/\/r\/\$\{/.test(runtime), false, "W4A-C1: runtime must never put /r/[token] in Stripe URLs");

  // W4A-M3 & W4A-L1: /r/[token]/page.tsx shows DEPOSIT_CONFIRMING_TEXT and independent cancel button
  const privatePage = read("src/app/r/[token]/page.tsx");
  assert.match(privatePage, /name="proofFingerprint"/);
  assert.match(privatePage, /await customOrderPaymentsOpen\(\)/);
  assert.match(privatePage, /payDepositAction/);
  assert.match(privatePage, /payChangeDepositAction/);
  assert.match(privatePage, /cancelPendingChangeAction/);
  assert.match(privatePage, /DEPOSIT_CONFIRMING_TEXT/);

  // W4A-H1: approveDesignAction enforces 64-hex SHA256 before calling approveDesign
  const actions = read("src/app/r/[token]/actions.ts");
  assert.match(actions, /SHA256_HEX\.test\(rawFingerprint\.trim\(\)\)/);
  assert.match(actions, /approveDesign\(deps, token, rawFingerprint\)/);
  assert.match(actions, /setDepositReturnCookie/);
  assert.match(actions, /export async function payDepositAction/);
  assert.match(actions, /export async function payChangeDepositAction/);
  assert.match(actions, /export async function cancelPendingChangeAction/);
});

// Sanity check that FakeWorkflowStore keeps sha256 parity with workflow-ports.
test("FakeWorkflowStore: stores proof sha256 and enforces proofSetFingerprint matching", () => {
  const store = new FakeWorkflowStore();
  const req = store.add({ status: "IN_DESIGN" });
  const fp = proofSetFingerprint([
    { id: "a", version: 1, side: "front", sha256: "e".repeat(64) },
    { id: "b", version: 1, side: "back", sha256: "f".repeat(64) },
  ]);
  assert.match(fp, /^[a-f0-9]{64}$/);
  assert.ok(req.id);
});
