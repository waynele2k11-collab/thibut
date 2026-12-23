---
name: thibut-money-ledger-payments
description: Rules for prices, quotes, cart, checkout, Stripe, webhooks, refunds, disputes, artist earnings, withholding and the ledger in Thi Bút. Use before touching any amount of money or any payment path.
---

# Money, payments and the ledger

## Amounts

- `BigInt` minor units with a currency (`1999n` USD). Parse and format only with
  `src/lib/money.ts`; percentages are basis points (`2000` = 20%) applied in `BigInt` with
  explicit rounding. `tests/frontend-design-a11y.test.ts` fails on float money in the UI.
- The server prices everything: `calculateItemQuote` in `src/lib/pricing/quote.ts`. The client
  sends ids and a quantity, never a price. `assertQuoteInvariants` must keep holding.

## Payments switch

- `PaymentSettings` per environment (production / preview / development): `OFF`, `TEST`, `LIVE`.
  Off is the default and the answer when anything is unclear (`src/lib/payments/online-payments.ts`,
  `src/lib/payments/gate.ts`). Every path that starts a payment calls `onlinePaymentsOpen()` on the
  server before reading the body; adding to the cart is refused while closed.
- A live key never works off Vercel production. Visitors get one fixed sentence when closed.
- The webhook (`src/lib/services/stripe/StripeWebhookService.ts`) never asks the switch: it records
  what Stripe says happened. It verifies the signature on the raw body, matches the event's
  `livemode` to the key, takes a lease per event (`webhookLease.ts`), and compares the paid amount
  and currency with the order's stored totals.

## Orders and snapshots

- Checkout freezes `OrderItemSnapshot`, `LicenseGrant` and the price components (INV-003..006).
  Nothing is recalculated from current prices later.
- Only `IN_HOUSE` products can be sold today (`src/lib/catalog/fulfilmentMode.ts`, and the
  fail-loudly check in `src/lib/inngest.ts`). Products are made by local makers and shipped by
  Thi Bút, which is the in-house flow. Widening it is a planned, reviewed change.

## Ledger

- Every `LedgerTransaction`'s postings sum to `0n` (INV-009): build them with the functions in
  `src/lib/services/LedgerService.ts` (`assertBalancedPostings`). A Postgres trigger enforces it
  too (`npm run test:db`).
- Refunds and disputes add new compensating postings; nothing is edited or deleted.

## Artist earnings (not built yet; founder decisions of Dec 22, 2026)

- **Do not write royalty or payout code until the commission split, holding period, payout
  minimum and the withholding scope are settled** (see `CLAUDE.md`).
- Known trap: catalog designs have a `LicenseOffer` of `0n`, so a paid order today writes a
  `CreatorEarning` of `0n` for the design's creator (`StripeWebhookService.ts`, the
  `creatorEarning.create` call). An artist's work must not be sold in `LIVE` before the royalty
  rule exists.
- Decided: artists outside the US sign a W-8BEN; 30% of the artist's share is withheld for the
  IRS (`taxWithheldMinor`, basis points, `BigInt`); no valid form, no payout. Tax IDs, dates of
  birth and addresses are stored encrypted and never logged.
- Partner discounts come out of Thi Bút's product margin, not the artist's fee (proposed).
