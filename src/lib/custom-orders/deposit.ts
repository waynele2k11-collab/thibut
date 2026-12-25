/**
 * Deposit arithmetic (docs/CUSTOM_ORDER_PLAN.md, section 1 D and founder answers 7 and 8). Pure.
 * Every amount is an integer number of minor units (cents) held in a BigInt. No floats.
 */

export const DEPOSIT_PERCENT_MIN = 1;
export const DEPOSIT_PERCENT_MAX = 50;
export const DEFAULT_DEPOSIT_PERCENT = 10;

/**
 * Founder answer 7: change deposits stop being credited once the remaining balance would fall
 * under this share of the quote; further changes are charged on top.
 */
export const BALANCE_FLOOR_PERCENT = 10;

export function isValidDepositPercent(percent: unknown): percent is number {
  return (
    typeof percent === "number" &&
    Number.isInteger(percent) &&
    percent >= DEPOSIT_PERCENT_MIN &&
    percent <= DEPOSIT_PERCENT_MAX
  );
}

/**
 * `percent` of `baseMinor`, rounded to the nearest cent with halves rounded up:
 * (base x percent + 50) / 100 in integer arithmetic. 10% of $1.05 (105) is 11 cents; 10% of
 * $1.04 is 10 cents. Throws on a negative base or a percent outside 1 to 50.
 */
export function percentOfMinor(baseMinor: bigint, percent: number): bigint {
  if (typeof baseMinor !== "bigint" || baseMinor < 0n) {
    throw new RangeError("The base amount must be a non-negative whole number of cents");
  }
  if (!isValidDepositPercent(percent)) {
    throw new RangeError("The deposit percent must be a whole number from 1 to 50");
  }
  return (baseMinor * BigInt(percent) + 50n) / 100n;
}

/** The first deposit: `percent` of the accepted quote (Custom) or of the template price. */
export function depositAmountMinor(baseMinor: bigint, percent: number): bigint {
  return percentOfMinor(baseMinor, percent);
}

/** The least the balance may be after credited deposits: 10% of the quote, same rounding. */
export function balanceFloorMinor(quoteTotalMinor: bigint): bigint {
  return percentOfMinor(quoteTotalMinor, BALANCE_FLOOR_PERCENT);
}

export interface ChangeDepositInput {
  /** The current accepted quote total. */
  quoteTotalMinor: bigint;
  /** Sum of deposits already paid AND credited toward the price. */
  creditedPaidMinor: bigint;
  percent: number;
}

export interface ChangeDepositDecision {
  amountMinor: bigint;
  /**
   * True when this deposit will count toward the final price. False when crediting it would
   * leave a balance under the floor: it is then charged on top of the price.
   */
  credited: boolean;
}

/** What a change request costs, and whether it will be credited (founder answer 7). */
export function changeDepositDecision(input: ChangeDepositInput): ChangeDepositDecision {
  const { quoteTotalMinor, creditedPaidMinor, percent } = input;
  if (typeof creditedPaidMinor !== "bigint" || creditedPaidMinor < 0n) {
    throw new RangeError("Credited deposits must be a non-negative whole number of cents");
  }
  const amountMinor = percentOfMinor(quoteTotalMinor, percent);
  const balanceAfter = quoteTotalMinor - creditedPaidMinor - amountMinor;
  return { amountMinor, credited: balanceAfter >= balanceFloorMinor(quoteTotalMinor) };
}

/**
 * The balance for the final order's items: the quote minus credited deposits, never below
 * zero. Shipping and tax are added by checkout, not here (founder answer 4).
 */
export function balanceDueMinor(quoteTotalMinor: bigint, creditedPaidMinor: bigint): bigint {
  if (typeof quoteTotalMinor !== "bigint" || quoteTotalMinor < 0n) {
    throw new RangeError("The quote total must be a non-negative whole number of cents");
  }
  if (typeof creditedPaidMinor !== "bigint" || creditedPaidMinor < 0n) {
    throw new RangeError("Credited deposits must be a non-negative whole number of cents");
  }
  const balance = quoteTotalMinor - creditedPaidMinor;
  return balance < 0n ? 0n : balance;
}

export interface PaidDepositRecord {
  /** "DEPOSIT" | "CHANGE" | "PHOTO_SWAP" | "BALANCE" */
  kind: string;
  amountMinor: bigint;
  /**
   * Immutable credited snapshot recorded at settlement time (migration 0028 / W4A-L2).
   * When present (`bigint`), takes precedence over dynamic floor replay so later quote
   * revisions never retroactively alter how much a settled deposit counted toward the price.
   */
  creditedMinor?: bigint | null;
  /**
   * Cumulative refunded amount against this payment from `CUSTOM_REFUND` ledger rows
   * (Wave 4b audit W4B-C2). Deducted immediately so partial refunds lower credited balance.
   */
  refundedMinor?: bigint | null;
}

/**
 * Pure settlement-time snapshot calculation (Wave 4b / W4A-L2): how much of a newly settled
 * payment counts toward the request's final price.
 *  - "DEPOSIT": full `amountMinor`.
 *  - "CHANGE": full `amountMinor` iff crediting it leaves at least BALANCE_FLOOR_PERCENT (10%)
 *    of `quoteTotalMinor` remaining; otherwise `0n` (charged on top).
 *  - "PHOTO_SWAP" / "BALANCE": `0n` (never credited as a deposit).
 */
export function computePaymentCreditedMinor(input: {
  kind: string;
  amountMinor: bigint;
  quoteTotalMinor: bigint;
  priorCreditedMinor: bigint;
}): bigint {
  if (typeof input.amountMinor !== "bigint" || input.amountMinor <= 0n) return 0n;
  if (typeof input.quoteTotalMinor !== "bigint" || input.quoteTotalMinor < 0n) {
    throw new RangeError("The quote total must be a non-negative whole number of cents");
  }
  if (typeof input.priorCreditedMinor !== "bigint" || input.priorCreditedMinor < 0n) {
    throw new RangeError("Credited deposits must be a non-negative whole number of cents");
  }
  if (input.kind === "DEPOSIT") return input.amountMinor;
  if (input.kind === "CHANGE") {
    const floor = balanceFloorMinor(input.quoteTotalMinor);
    const balanceAfter = input.quoteTotalMinor - input.priorCreditedMinor - input.amountMinor;
    return balanceAfter >= floor ? input.amountMinor : 0n;
  }
  return 0n;
}

/**
 * Computes total credited deposits toward the quote total (founder answers 7 & 8, W4A-L2, W4B-C2):
 *  - Any `refundedMinor` on a payment reduces its remaining net paid amount immediately, so
 *    partial deposit refunds can never over-credit the final balance.
 *  - If a payment carries an immutable `creditedMinor` snapshot (migration 0028), that exact
 *    snapshot (clamped to remaining net paid) is used so later quote revisions never alter
 *    settled credits.
 *  - Otherwise falls back to chronological floor replay for legacy/pre-0028 rows.
 *  - "PHOTO_SWAP" and "BALANCE" are never credited as deposits.
 */
export function creditedDepositsMinor(
  quoteTotalMinor: bigint,
  paidPayments: readonly PaidDepositRecord[]
): bigint {
  if (typeof quoteTotalMinor !== "bigint" || quoteTotalMinor < 0n) {
    throw new RangeError("The quote total must be a non-negative whole number of cents");
  }
  const floor = balanceFloorMinor(quoteTotalMinor);
  let credited = 0n;
  for (const payment of paidPayments) {
    if (typeof payment.amountMinor !== "bigint" || payment.amountMinor <= 0n) continue;
    if (payment.kind === "BALANCE" || payment.kind === "PHOTO_SWAP") continue;
    const refunded =
      typeof payment.refundedMinor === "bigint" && payment.refundedMinor > 0n
        ? payment.refundedMinor
        : 0n;
    const netRemaining = payment.amountMinor > refunded ? payment.amountMinor - refunded : 0n;
    if (netRemaining <= 0n) continue;
    if (typeof payment.creditedMinor === "bigint") {
      if (payment.creditedMinor > 0n) {
        credited += payment.creditedMinor > netRemaining ? netRemaining : payment.creditedMinor;
      }
      continue;
    }
    if (payment.kind === "DEPOSIT") {
      credited += netRemaining;
    } else if (payment.kind === "CHANGE") {
      if (quoteTotalMinor - credited - netRemaining >= floor) {
        credited += netRemaining;
      }
    }
  }
  return credited > quoteTotalMinor ? quoteTotalMinor : credited;
}

export const FREE_PHOTO_SWAPS_MIN = 0;
export const FREE_PHOTO_SWAPS_MAX = 5;
/** Personalized: photo changes per order, the free ones included (review PT-M3). */
export const DEFAULT_MAX_PHOTO_SWAPS = 3;
export const MAX_PHOTO_SWAPS_LIMIT = 10;

/** How many more photo changes an order may have. Never negative. */
export function photoSwapsLeft(swapsUsed: number, maxSwaps: number): number {
  if (!Number.isInteger(swapsUsed) || swapsUsed < 0) return 0;
  if (!Number.isInteger(maxSwaps) || maxSwaps < 0) return 0;
  return Math.max(0, maxSwaps - swapsUsed);
}

/** Personalized: founder answer 8, the free swaps are counted per order. */
export function photoSwapIsFree(freeSwapsUsed: number, freeSwapsAllowed: number): boolean {
  if (!Number.isInteger(freeSwapsUsed) || freeSwapsUsed < 0) return false;
  if (!Number.isInteger(freeSwapsAllowed) || freeSwapsAllowed < 0) return false;
  return freeSwapsUsed < freeSwapsAllowed;
}
