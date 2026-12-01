/**
 * Quote lines (docs/CUSTOM_ORDER_PLAN.md, section 6). Pure. Integer minor units in BigInt only.
 * The server computes the total; nothing here is ever taken from the browser as a total.
 */

export const QUOTE_LINE_KINDS = ["BASE", "SIDE", "EXTRA", "DISCOUNT"] as const;
export type QuoteLineKind = (typeof QUOTE_LINE_KINDS)[number];

export interface QuoteLine {
  kind: QuoteLineKind;
  label: string;
  /** Always zero or more. A DISCOUNT line is subtracted. */
  amountMinor: bigint;
}

export const QUOTE_MAX_LINES = 12;
export const QUOTE_LABEL_MAX = 120;
/** $100,000.00: far above any piece, low enough to catch a slipped decimal point. */
export const QUOTE_MAX_TOTAL_MINOR = 10_000_000n;

export type QuoteError =
  | "no-lines"
  | "too-many-lines"
  | "bad-kind"
  | "bad-label"
  | "bad-amount"
  | "no-base"
  | "two-bases"
  | "total-not-positive"
  | "total-too-large";

export type QuoteResult =
  | { ok: true; lines: QuoteLine[]; totalMinor: bigint }
  | { ok: false; error: QuoteError };

/** Checks the lines and adds them up. Exactly one BASE line; the total must be above zero. */
export function computeQuote(lines: readonly QuoteLine[]): QuoteResult {
  if (!Array.isArray(lines) || lines.length === 0) return { ok: false, error: "no-lines" };
  if (lines.length > QUOTE_MAX_LINES) return { ok: false, error: "too-many-lines" };

  let total = 0n;
  let bases = 0;
  const clean: QuoteLine[] = [];
  for (const line of lines) {
    if (!line || !(QUOTE_LINE_KINDS as readonly string[]).includes(line.kind)) {
      return { ok: false, error: "bad-kind" };
    }
    const label = typeof line.label === "string" ? line.label.trim() : "";
    if (label.length === 0 || label.length > QUOTE_LABEL_MAX) {
      return { ok: false, error: "bad-label" };
    }
    if (typeof line.amountMinor !== "bigint" || line.amountMinor < 0n) {
      return { ok: false, error: "bad-amount" };
    }
    if (line.amountMinor > QUOTE_MAX_TOTAL_MINOR) return { ok: false, error: "total-too-large" };
    if (line.kind === "BASE") bases += 1;
    total += line.kind === "DISCOUNT" ? -line.amountMinor : line.amountMinor;
    clean.push({ kind: line.kind, label, amountMinor: line.amountMinor });
  }
  if (bases === 0) return { ok: false, error: "no-base" };
  if (bases > 1) return { ok: false, error: "two-bases" };
  if (total <= 0n) return { ok: false, error: "total-not-positive" };
  if (total > QUOTE_MAX_TOTAL_MINOR) return { ok: false, error: "total-too-large" };
  return { ok: true, lines: clean, totalMinor: total };
}

/** The shape stored in `DesignRequestQuote.linesJson`: amounts as decimal strings. */
export interface StoredQuoteLine {
  kind: QuoteLineKind;
  label: string;
  amountMinor: string;
}

export function serializeQuoteLines(lines: readonly QuoteLine[]): StoredQuoteLine[] {
  return lines.map((line) => ({
    kind: line.kind,
    label: line.label,
    amountMinor: line.amountMinor.toString(),
  }));
}

/** Reads stored lines back. Null when the stored value is not what `serializeQuoteLines` wrote. */
export function parseStoredQuoteLines(value: unknown): QuoteLine[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > QUOTE_MAX_LINES) return null;
  const lines: QuoteLine[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) return null;
    const record = item as Record<string, unknown>;
    const kind = record.kind;
    const label = record.label;
    const amount = record.amountMinor;
    if (typeof kind !== "string" || !(QUOTE_LINE_KINDS as readonly string[]).includes(kind)) {
      return null;
    }
    if (typeof label !== "string" || typeof amount !== "string" || !/^\d{1,12}$/.test(amount)) {
      return null;
    }
    lines.push({ kind: kind as QuoteLineKind, label, amountMinor: BigInt(amount) });
  }
  return lines;
}

export const QUOTE_ERROR_TEXT: Record<QuoteError, string> = {
  "no-lines": "Add at least one line.",
  "too-many-lines": `A quote can have at most ${QUOTE_MAX_LINES} lines.`,
  "bad-kind": "One line has an unknown type.",
  "bad-label": `Every line needs a name of 1 to ${QUOTE_LABEL_MAX} characters.`,
  "bad-amount": "Every amount must be zero or more.",
  "no-base": "The quote needs a base price line.",
  "two-bases": "The quote can have only one base price line.",
  "total-not-positive": "The total must be more than zero.",
  "total-too-large": "The total is too large. Check for a misplaced decimal point.",
};
