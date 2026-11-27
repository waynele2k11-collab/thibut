/**
 * Turns the admin's quote form into quote lines (docs/CUSTOM_ORDER_PLAN.md, section 6).
 * Amounts are typed in dollars and become integer minor units here; the double-sided uplift
 * comes from the existing catalog rule (`resolveSideSurchargeMinor`), never from the form.
 * The total is computed later by `computeQuote`. Pure.
 */
import { parseDecimalDollarsToMinor } from "@/lib/money";
import { SIDE_PRICING_MULTIPLIER, resolveSideSurchargeMinor } from "@/lib/pricing/quote";
import type { QuoteLine } from "@/lib/custom-orders/quote";

export const QUOTE_EXTRA_ROWS = 3;

export interface QuoteFormContext {
  requestId: string;
  sides: "single" | "double";
  /** Basis points from the request's product (16000 = 1.6x). */
  doubleSidedMultiplierBps: number | null;
}

export type QuoteFormResult = { ok: true; lines: QuoteLine[] } | { ok: false; message: string };

function dollars(raw: FormDataEntryValue | null): bigint | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  try {
    return parseDecimalDollarsToMinor(raw);
  } catch {
    return null;
  }
}

export function quoteLinesFromForm(formData: FormData, context: QuoteFormContext): QuoteFormResult {
  const base = dollars(formData.get("base"));
  if (base === null || base <= 0n) {
    return { ok: false, message: "Enter the base price in dollars, for example 99 or 99.50." };
  }
  const lines: QuoteLine[] = [{ kind: "BASE", label: "Base price", amountMinor: base }];

  if (context.sides === "double") {
    let uplift: bigint;
    try {
      uplift = resolveSideSurchargeMinor(
        {
          id: context.requestId,
          active: true,
          product: {
            sidePricing: SIDE_PRICING_MULTIPLIER,
            doubleSidedMultiplierBps: context.doubleSidedMultiplierBps,
          },
        },
        "both",
        base
      );
    } catch {
      return {
        ok: false,
        message: "Set the double-sided multiplier for this product in Catalog first.",
      };
    }
    lines.push({ kind: "SIDE", label: "Double-sided", amountMinor: uplift });
  }

  for (let row = 1; row <= QUOTE_EXTRA_ROWS; row++) {
    const label = formData.get(`extraLabel${row}`);
    const rawAmount = formData.get(`extraAmount${row}`);
    const hasLabel = typeof label === "string" && label.trim() !== "";
    const hasAmount = typeof rawAmount === "string" && rawAmount.trim() !== "";
    if (!hasLabel && !hasAmount) continue;
    const amount = dollars(rawAmount);
    if (!hasLabel || amount === null) {
      return { ok: false, message: `Extra ${row} needs both a name and an amount in dollars.` };
    }
    lines.push({ kind: "EXTRA", label: String(label), amountMinor: amount });
  }

  const rawDiscount = formData.get("discount");
  if (typeof rawDiscount === "string" && rawDiscount.trim() !== "") {
    const discount = dollars(rawDiscount);
    if (discount === null) return { ok: false, message: "Enter the discount in dollars, or leave it empty." };
    if (discount > 0n) lines.push({ kind: "DISCOUNT", label: "Discount", amountMinor: discount });
  }
  return { ok: true, lines };
}
