/**
 * The "From $49.00" line of a design that is made to order (a Personalized design whose
 * form is not open: its page asks for a request). Pure: no database, no framework.
 *
 * The price is never typed here. It is the lowest price among the sizes the design's product
 * really offers in the price list (admin, Catalog, Products & Prices), so it follows that
 * list. With no size that has a price above zero there is no number to show, and the page
 * says "Price on request".
 */
import { fill } from "@/i18n/dictionaries";
import { formatMinor } from "@/lib/money";

/** The lowest amount above zero, or null when there is none. */
export function lowestPriceMinor(prices: ReadonlyArray<bigint | null | undefined>): bigint | null {
  let lowest: bigint | null = null;
  for (const price of prices) {
    if (typeof price !== "bigint" || price <= 0n) continue;
    if (lowest === null || price < lowest) lowest = price;
  }
  return lowest;
}

/** "$49.00" for the lowest amount above zero, or null. */
export function lowestPriceLabel(prices: ReadonlyArray<bigint | null | undefined>): string | null {
  const lowest = lowestPriceMinor(prices);
  return lowest === null ? null : formatMinor(lowest);
}

/** The line itself, in the page's language: "From $49.00", or "Price on request". */
export function startingPriceLine(
  words: { fromPrice: string; priceOnRequest: string },
  fromLabel: string | null | undefined
): string {
  return fromLabel ? fill(words.fromPrice, { price: fromLabel }) : words.priceOnRequest;
}
