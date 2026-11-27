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

export const FREE_PHOTO_SWAPS_MIN = 0;
export const FREE_PHOTO_SWAPS_MAX = 5;

/** Personalized: founder answer 8, the free swaps are counted per order. */
export function photoSwapIsFree(freeSwapsUsed: number, freeSwapsAllowed: number): boolean {
  if (!Number.isInteger(freeSwapsUsed) || freeSwapsUsed < 0) return false;
  if (!Number.isInteger(freeSwapsAllowed) || freeSwapsAllowed < 0) return false;
  return freeSwapsUsed < freeSwapsAllowed;
}

/** The plain-words rule shown before a customer submits or pays. One place, so it cannot drift. */
export function depositRuleSentences(percent: number): string[] {
  return [
    `Design starts after a ${percent}% deposit on your quote.`,
    "The deposit counts toward your final price.",
    "If you decide not to go ahead after work has started, the deposit is kept.",
    "If Thi Bút cannot deliver your design, the deposit is returned.",
    `Each change after the first design costs a further ${percent}% of the quote, paid before we redo it, and also counts toward the final price.`,
  ];
}
