import "server-only";
/**
 * Prisma + Stripe runtime adapter for custom-order deposit & change-deposit checkout
 * (Wave 4a / TB-M05a). Lives under `src/lib/payments/` so `src/lib/custom-orders/` stays
 * cleanly decoupled from Stripe SDK imports. Never logs link tokens, emails, or customer text.
 */
import crypto from "node:crypto";
import prisma from "@/lib/prisma";
import { onlinePaymentsOpen } from "@/lib/payments/gate";
import { getAppBaseUrl } from "@/lib/security/redirect";
import { STRIPE_CURRENCY, stripe } from "@/lib/stripe";
import { DEPOSIT_RETURN_PATH } from "@/lib/custom-orders/upload-ticket";
import {
  CUSTOM_ORDER_DEPOSIT_FLOW,
  type AttachSessionOutcome,
  type CustomOrderDepositStore,
  type DepositCheckoutDeps,
  type InspectSessionOutcome,
  type PreparedDepositPayment,
  type StripeDepositCheckoutPort,
} from "@/lib/custom-orders/deposit-checkout";
import { workflowDeps } from "@/lib/custom-orders/runtime";

class TxAborted extends Error {}

const MAX_STRIPE_UNIT_AMOUNT = BigInt(Number.MAX_SAFE_INTEGER);

/** Converts a positive BigInt minor-unit integer to Stripe's required integer cents safely (R-506). */
function toStripeUnitAmount(amountMinor: bigint): number {
  if (amountMinor <= 0n || amountMinor > MAX_STRIPE_UNIT_AMOUNT) {
    throw new Error("Deposit amount out of Stripe safe integer range");
  }
  const parsed = Number.parseInt(amountMinor.toString(), 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error("Deposit amount could not be serialized for Stripe");
  }
  return parsed;
}

function deterministicKey(prefix: string, paymentId: string, salt?: string): string {
  if (!salt) return `${prefix}:${paymentId}`;
  const digest = crypto.createHash("sha256").update(`${paymentId}:${salt}`, "utf8").digest("hex").slice(0, 16);
  return `${prefix}:${paymentId}:${digest}`;
}

export const prismaCustomOrderDepositStore: CustomOrderDepositStore = {
  async prepareFirstDepositPayment(input): Promise<PreparedDepositPayment | null> {
    try {
      return await prisma.$transaction(async (tx) => {
        const locked = await tx.designRequest.updateMany({
          where: {
            id: input.requestId,
            status: "AWAITING_DEPOSIT",
            linkTokenHash: input.expectTokenHash,
            heldAt: null,
          },
          data: { id: input.requestId },
        });
        if (locked.count !== 1) throw new TxAborted();

        const quote = await tx.designRequestQuote.findFirst({
          where: { id: input.quoteId, requestId: input.requestId, status: "SENT" },
          select: { id: true, totalMinor: true },
        });
        if (!quote || quote.totalMinor !== input.baseMinor) throw new TxAborted();

        const alreadyPaid = await tx.designRequestPayment.count({
          where: { requestId: input.requestId, kind: "DEPOSIT", status: "PAID" },
        });
        if (alreadyPaid > 0) throw new TxAborted();

        const existingPending = await tx.designRequestPayment.findFirst({
          where: {
            requestId: input.requestId,
            kind: "DEPOSIT",
            quoteId: input.quoteId,
            amountMinor: input.amountMinor,
            status: "PENDING",
          },
          orderBy: { createdAt: "desc" },
          select: { id: true, stripeCheckoutSessionId: true },
        });
        if (existingPending) {
          return {
            paymentId: existingPending.id,
            reusedSessionId: existingPending.stripeCheckoutSessionId,
            changeId: null,
            idempotencyKey: deterministicKey("custom-deposit", existingPending.id),
          };
        }

        const stale = await tx.designRequestPayment.findFirst({
          where: { requestId: input.requestId, kind: "DEPOSIT", status: "PENDING" },
          orderBy: { createdAt: "desc" },
          select: { stripeCheckoutSessionId: true },
        });
        await tx.designRequestPayment.updateMany({
          where: { requestId: input.requestId, kind: "DEPOSIT", status: "PENDING" },
          data: { status: "VOID" },
        });

        const created = await tx.designRequestPayment.create({
          data: {
            requestId: input.requestId,
            kind: "DEPOSIT",
            quoteId: input.quoteId,
            baseMinor: input.baseMinor,
            ratePercent: input.ratePercent,
            amountMinor: input.amountMinor,
            currency: "USD",
            status: "PENDING",
            termsAcceptedAt: input.at,
          },
          select: { id: true },
        });
        return {
          paymentId: created.id,
          reusedSessionId: null,
          changeId: null,
          idempotencyKey: deterministicKey("custom-deposit", created.id),
          supersededSessionId: stale?.stripeCheckoutSessionId ?? null,
        };
      });
    } catch (error: unknown) {
      if (error instanceof TxAborted) return null;
      throw error;
    }
  },

  async beginChangeDepositPayment(input): Promise<PreparedDepositPayment | null> {
    try {
      return await prisma.$transaction(async (tx) => {
        const moved = await tx.designRequest.updateMany({
          where: {
            id: input.requestId,
            status: "DESIGN_READY",
            tier: "CUSTOM",
            linkTokenHash: input.expectTokenHash,
            heldAt: null,
            acceptedQuoteId: input.quoteId,
          },
          data: { status: "CHANGE_AWAITING_DEPOSIT" },
        });
        if (moved.count !== 1) throw new TxAborted();

        const pendingQuoteCount = await tx.designRequestQuote.count({
          where: { requestId: input.requestId, status: "SENT" },
        });
        if (pendingQuoteCount > 0) throw new TxAborted();

        const latestSent = await tx.designProof.findFirst({
          where: {
            id: input.proofId,
            requestId: input.requestId,
            version: input.proofVersion,
            sentAt: { not: null },
            deletedAt: null,
          },
          select: { id: true },
        });
        const newerSent = await tx.designProof.count({
          where: {
            requestId: input.requestId,
            version: { gt: input.proofVersion },
            sentAt: { not: null },
            deletedAt: null,
          },
        });
        if (!latestSent || newerSent > 0) throw new TxAborted();

        const change = await tx.designRequestChange.create({
          data: {
            requestId: input.requestId,
            proofId: input.proofId,
            comment: input.comment,
            status: "OPEN",
          },
          select: { id: true },
        });

        const payment = await tx.designRequestPayment.create({
          data: {
            requestId: input.requestId,
            kind: "CHANGE",
            quoteId: input.quoteId,
            changeId: change.id,
            baseMinor: input.baseMinor,
            ratePercent: input.ratePercent,
            amountMinor: input.amountMinor,
            currency: "USD",
            status: "PENDING",
            termsAcceptedAt: input.at,
          },
          select: { id: true },
        });

        await tx.designRequestEvent.create({
          data: {
            requestId: input.requestId,
            actor: "CUSTOMER",
            type: "CHANGE_AWAITING_DEPOSIT",
            detail: {
              proofVersion: input.proofVersion,
              changeId: change.id,
              paymentId: payment.id,
              amountMinor: input.amountMinor.toString(),
              credited: input.credited,
            },
          },
        });

        return {
          paymentId: payment.id,
          reusedSessionId: null,
          changeId: change.id,
          idempotencyKey: deterministicKey("custom-change", payment.id),
        };
      });
    } catch (error: unknown) {
      if (error instanceof TxAborted) return null;
      throw error;
    }
  },

  async resumeChangeDepositPayment(input): Promise<PreparedDepositPayment | null> {
    try {
      return await prisma.$transaction(async (tx) => {
        const locked = await tx.designRequest.updateMany({
          where: {
            id: input.requestId,
            status: "CHANGE_AWAITING_DEPOSIT",
            tier: "CUSTOM",
            linkTokenHash: input.expectTokenHash,
            heldAt: null,
            acceptedQuoteId: input.quoteId,
          },
          data: { id: input.requestId },
        });
        if (locked.count !== 1) throw new TxAborted();

        const openChange = await tx.designRequestChange.findFirst({
          where: { requestId: input.requestId, status: "OPEN" },
          orderBy: { createdAt: "desc" },
          select: { id: true },
        });
        if (!openChange) throw new TxAborted();

        const existing = await tx.designRequestPayment.findFirst({
          where: { changeId: openChange.id },
          select: { id: true, status: true, amountMinor: true, stripeCheckoutSessionId: true },
        });
        if (existing) {
          // Audit W4A-M1: NEVER overwrite PAID, REFUNDED, or DISPUTED payment rows!
          if (existing.status !== "PENDING" && existing.status !== "VOID") throw new TxAborted();
          if (existing.status === "PENDING" && existing.amountMinor === input.amountMinor) {
            return {
              paymentId: existing.id,
              reusedSessionId: existing.stripeCheckoutSessionId,
              changeId: openChange.id,
              idempotencyKey: deterministicKey("custom-change", existing.id),
            };
          }
          const oldSession = existing.stripeCheckoutSessionId;
          await tx.designRequestPayment.update({
            where: { id: existing.id },
            data: {
              status: "PENDING",
              quoteId: input.quoteId,
              baseMinor: input.baseMinor,
              ratePercent: input.ratePercent,
              amountMinor: input.amountMinor,
              stripeCheckoutSessionId: null,
              termsAcceptedAt: input.at,
            },
          });
          return {
            paymentId: existing.id,
            reusedSessionId: null,
            changeId: openChange.id,
            idempotencyKey: deterministicKey(
              "custom-change",
              existing.id,
              oldSession ?? `amt-${input.amountMinor.toString()}`
            ),
            supersededSessionId: existing.status === "PENDING" ? oldSession : null,
          };
        }

        const created = await tx.designRequestPayment.create({
          data: {
            requestId: input.requestId,
            kind: "CHANGE",
            quoteId: input.quoteId,
            changeId: openChange.id,
            baseMinor: input.baseMinor,
            ratePercent: input.ratePercent,
            amountMinor: input.amountMinor,
            currency: "USD",
            status: "PENDING",
            termsAcceptedAt: input.at,
          },
          select: { id: true },
        });
        return {
          paymentId: created.id,
          reusedSessionId: null,
          changeId: openChange.id,
          idempotencyKey: deterministicKey("custom-change", created.id),
        };
      });
    } catch (error: unknown) {
      if (error instanceof TxAborted) return null;
      throw error;
    }
  },

  async replaceExpiredPayment(input): Promise<PreparedDepositPayment | null> {
    try {
      return await prisma.$transaction(async (tx) => {
        if (input.kind === "DEPOSIT") {
          const voided = await tx.designRequestPayment.updateMany({
            where: {
              id: input.paymentId,
              requestId: input.requestId,
              status: "PENDING",
              stripeCheckoutSessionId: input.expiredSessionId,
            },
            data: { status: "VOID" },
          });
          if (voided.count !== 1) throw new TxAborted();

          const created = await tx.designRequestPayment.create({
            data: {
              requestId: input.requestId,
              kind: "DEPOSIT",
              quoteId: input.quoteId,
              baseMinor: input.baseMinor,
              ratePercent: input.ratePercent,
              amountMinor: input.amountMinor,
              currency: "USD",
              status: "PENDING",
              termsAcceptedAt: input.at,
            },
            select: { id: true },
          });
          return {
            paymentId: created.id,
            reusedSessionId: null,
            changeId: null,
            idempotencyKey: deterministicKey("custom-deposit", created.id),
          };
        }

        // CHANGE has unique changeId: clear stripeCheckoutSessionId ONLY when it still holds expiredSessionId.
        const cleared = await tx.designRequestPayment.updateMany({
          where: {
            id: input.paymentId,
            requestId: input.requestId,
            status: "PENDING",
            stripeCheckoutSessionId: input.expiredSessionId,
          },
          data: {
            stripeCheckoutSessionId: null,
            termsAcceptedAt: input.at,
          },
        });
        if (cleared.count !== 1) throw new TxAborted();

        return {
          paymentId: input.paymentId,
          reusedSessionId: null,
          changeId: input.changeId,
          idempotencyKey: deterministicKey("custom-change", input.paymentId, input.expiredSessionId),
        };
      });
    } catch (error: unknown) {
      if (error instanceof TxAborted) return null;
      throw error;
    }
  },

  async attachCheckoutSession(
    paymentId: string,
    stripeCheckoutSessionId: string
  ): Promise<AttachSessionOutcome> {
    // Atomic compare-and-set: never overwrite an already-attached Checkout session (audit W4A-C3).
    const updated = await prisma.designRequestPayment.updateMany({
      where: { id: paymentId, status: "PENDING", stripeCheckoutSessionId: null },
      data: { stripeCheckoutSessionId },
    });
    if (updated.count === 1) return { attached: true };
    const current = await prisma.designRequestPayment.findUnique({
      where: { id: paymentId },
      select: { stripeCheckoutSessionId: true },
    });
    return { attached: false, existingSessionId: current?.stripeCheckoutSessionId ?? null };
  },

  async cancelPendingChange(input) {
    try {
      const expiredSessionId = await prisma.$transaction(async (tx) => {
        const openChange = await tx.designRequestChange.findFirst({
          where: { requestId: input.requestId, status: "OPEN" },
          orderBy: { createdAt: "desc" },
          select: { id: true },
        });
        if (!openChange) throw new TxAborted();

        const paidForChange = await tx.designRequestPayment.count({
          where: { changeId: openChange.id, status: "PAID" },
        });
        if (paidForChange > 0) throw new TxAborted();

        const moved = await tx.designRequest.updateMany({
          where: {
            id: input.requestId,
            status: "CHANGE_AWAITING_DEPOSIT",
            tier: "CUSTOM",
            linkTokenHash: input.expectTokenHash,
            heldAt: null,
          },
          data: { status: "DESIGN_READY" },
        });
        if (moved.count !== 1) throw new TxAborted();

        const pendingRow = await tx.designRequestPayment.findFirst({
          where: { changeId: openChange.id, status: "PENDING" },
          select: { stripeCheckoutSessionId: true },
        });
        await tx.designRequestPayment.updateMany({
          where: { changeId: openChange.id, status: "PENDING" },
          data: { status: "VOID" },
        });
        await tx.designRequestChange.updateMany({
          where: { id: openChange.id, status: "OPEN" },
          data: { status: "WITHDRAWN" },
        });
        await tx.designRequestEvent.create({
          data: {
            requestId: input.requestId,
            actor: "CUSTOMER",
            type: "CHANGE_CANCELLED",
            detail: { changeId: openChange.id },
          },
        });
        return pendingRow?.stripeCheckoutSessionId ?? null;
      });
      return { ok: true as const, expiredSessionId };
    } catch (error: unknown) {
      if (error instanceof TxAborted) return { ok: false as const };
      throw error;
    }
  },
};

const stripeDepositCheckoutPort: StripeDepositCheckoutPort = {
  async inspectSession(sessionId: string): Promise<InspectSessionOutcome> {
    try {
      const existing = await stripe.checkout.sessions.retrieve(sessionId);
      if (existing.status === "open" && existing.payment_status === "unpaid" && existing.url) {
        return { state: "open", url: existing.url };
      }
      if (existing.status === "complete" || existing.payment_status === "paid") {
        return { state: "complete" };
      }
      if (existing.status === "expired") {
        return { state: "expired" };
      }
      return { state: "error" };
    } catch {
      // Never treat transient Stripe API errors as "expired" (audit W4A-C3).
      return { state: "error" };
    }
  },

  async expireSession(sessionId: string): Promise<void> {
    try {
      await stripe.checkout.sessions.expire(sessionId);
    } catch {
      // Already expired or completed; best-effort only.
    }
  },

  async createDepositSession(input): Promise<{ id: string; url: string }> {
    const unitAmount = toStripeUnitAmount(input.amountMinor);
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        // Audit W4A-H4: card-only synchronous settlement matching CheckoutService.ts.
        payment_method_types: ["card"],
        customer_email: input.customerEmail,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: STRIPE_CURRENCY,
              unit_amount: unitAmount,
              product_data: {
                name: input.label,
                description: input.description,
              },
            },
          },
        ],
        metadata: {
          flow: CUSTOM_ORDER_DEPOSIT_FLOW,
          designRequestId: input.requestId,
          designRequestPaymentId: input.paymentId,
          paymentKind: input.kind,
          quoteId: input.quoteId,
          ...(input.changeId ? { changeId: input.changeId } : {}),
        },
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
      },
      { idempotencyKey: input.idempotencyKey }
    );
    if (!session.url) {
      throw new Error("Stripe Checkout session missing redirect URL");
    }
    return { id: session.id, url: session.url };
  },
};

export function depositCheckoutDeps(): DepositCheckoutDeps {
  return {
    workflow: workflowDeps(),
    payments: prismaCustomOrderDepositStore,
    stripe: stripeDepositCheckoutPort,
    paymentsOpen: () => onlinePaymentsOpen(),
    // Audit W4A-C1: tokenless return URLs — `/r/[token]` is NEVER passed to Stripe.
    returnUrls: (doneCode) => {
      const base = getAppBaseUrl();
      return {
        successUrl: `${base}${DEPOSIT_RETURN_PATH}?result=${doneCode}`,
        cancelUrl: `${base}${DEPOSIT_RETURN_PATH}?result=payment-cancelled`,
      };
    },
  };
}
