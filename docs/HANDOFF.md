# Thi Bút: where the project stands (updated 24 Dec 2026)

## Wave 5 (TB-M06): Fulfillment Adapter (`LocalSubcontractAdapter` + `PodAdapter`), Admin Dispatch Queue & Tracking Webhooks (24 Dec 2026)

Branch: `feat/wave-5-fulfillment-adapter` (stacked on `feat/wave-4b-balance-handoff` @ `7546044`). Independent adversarial review: `docs/WAVE5_FULFILLMENT_REVIEW.md` (3 Critical, 3 High, 4 Medium, 2 Low found; **all 12 fixed with regression tests**; verdict **GO**).

### What changed
- **Additive migration `0029_production_jobs`:** Adds three strictly additive tables (`ProductionMaker`, `ProductionJob`, `ProductionJobEvent`) with `ON DELETE RESTRICT`, SQL `CHECK` constraints, and partial unique indexes (`ProductionJob_active_item_uidx`, `ProductionJob_active_custom_uidx`) enforcing at most one active job per catalog item or custom order. Zero `ALTER`/`DROP` on existing tables; safe if deployed before migration (`/adm/admin/orders/fulfillment` displays a clear migration `0029` notice; `/api/webhooks/fulfillment` returns `503`).
- **Unified `FulfillmentProvider` Interface (`src/lib/fulfillment/`):**
  - `LocalSubcontractAdapter` (`LOCAL_SUBCONTRACT`, default local makers) and `PodAdapter` (`POD`, manual-packet default with pluggable API transport) behind one `FulfillmentProvider` contract.
  - Mechanically enforces founder Dec 22, 2026 rule: a new maker's first order (`completedJobsCount < 1`) ALWAYS routes `VIA_THIBUT` for Thi Bút inspection; `VIA_THIBUT` jobs cannot be shipped without physical `QC_PASSED` by Admin, and webhooks can never self-complete `VIA_THIBUT` jobs.
  - Service-layer `evaluateDispatchGates` runs inside `prisma.$transaction` under an `Order` lock (paid allowlist, zero disputed/refunded order or custom-deposit payments, physical item check, active artist rights + non-revoked license, full approved proof `sha256` binding, active maker).
  - Vendor packets never carry buyer email, phone, or private link tokens; persisted `packetSummaryJson` redacts recipient street/name/ZIP PII (`redactVendorPacketForStorage`).
  - Split-shipment `syncOrderFulfillmentFromJobsTx` requires ALL physical `OrderItem`s to reach `DELIVERED` / `SHIPPED` before completing/shipping the `Order` (never resurrecting refunded/cancelled orders), and sets `closedAt` + `linkExpiresAt: linkExpiryAfterClose(now)` + `DesignRequestEvent` on delivered custom orders for 365-day file retention.
- **Signed Tracking Webhook (`POST /api/webhooks/fulfillment`):** Streaming 64 KB cap (`readBodyCapped`), HMAC-SHA256 signature + 5-minute Unix-seconds replay check (`FULFILLMENT_WEBHOOK_SECRET`), strict Zod validation (blocking URLs/control chars), race-free `WebhookEvent(provider: "FULFILLMENT")` lease, and `WEBHOOK_IGNORED` audit trail.
- **Admin Dispatch Queue (`/adm/admin/orders/fulfillment`):** Stitch-compliant maker registry, paid-order dispatch panel, QC Pass/Fail + maker-reassignable reprint flow, and signed `CO-L6` admin notices. Linked from `/adm/admin/orders`.

### Founder deploy steps (in order)
1. **Verify target database (read-only):**
   ```bash
   node --env-file=.env.local node_modules/prisma/build/index.js migrate status
   ```
   Confirm `0028_custom_order_payment_credits` and `0029_production_jobs` are pending on Neon production (`neondb`).
2. **Apply additive migrations (`0028` + `0029`):**
   ```bash
   node --env-file=.env.local node_modules/prisma/build/index.js migrate deploy
   ```
3. **Optional Environment Variable:** Add `FULFILLMENT_WEBHOOK_SECRET` (random >= 32-char secret) in Vercel ONLY when connecting an automated POD/maker tracking webhook. Until set, `/api/webhooks/fulfillment` safely fails closed (`503`) while manual admin dispatch, QC, and tracking work immediately.
4. **Push & merge PR:** Push `feat/wave-5-fulfillment-adapter` (which stacks Wave 4b + Wave 5 cleanly on top of Wave 4a) and merge into `main` with **"Create a merge commit"**.

### Rollback
Revert the Wave 5 merge commit on `main`. The three additive tables (`ProductionMaker`, `ProductionJob`, `ProductionJobEvent`) remain safely unused without a DB restore.

---

## Wave 4b (TB-M05b): Custom Order Balance Checkout, `creditedMinor` Snapshot & Frozen Order Handoff (24 Dec 2026)

Branch: `feat/wave-4b-balance-handoff` (stacked on `feat/wave-4a-deposits-proofs` @ `4746667`). Independent adversarial review: `docs/WAVE4B_BALANCE_HANDOFF_REVIEW.md` (3 Critical, 3 High, 4 Medium, 2 Low found; **all 12 fixed with regression tests**; verdict **GO**).

### What changed
- **Additive migration `0028_custom_order_payment_credits` (`W4A-L2`):** Adds side-table `DesignRequestPaymentCredit` (`paymentId` PK → `DesignRequestPayment(id) ON DELETE RESTRICT`, `requestId`, `quoteId`, `creditedMinor BIGINT CHECK >= 0`, `currency = 'USD'`, `recordedAt`) with zero `ALTER`/`DROP` on existing tables. Safe if deployed ahead of migration (`loadPaymentCreditsSafe` and `isPaymentCreditTableAvailable` tolerate `P2021`/`P2022`/`TypeError` with 60s backoff outside Postgres transactions).
- **Immutable Deposit Credit Snapshots & Partial Refund Deduction (`W4B-C2`, `W4B-H3`):**
  - `computePaymentCreditedMinor` & `creditedDepositsMinor` (`src/lib/custom-orders/deposit.ts`) freeze settled deposit/change credits so later quote revisions never drift credited totals, and deduct partial `CUSTOM_REFUND` ledger totals immediately. Unprogressed/late `VOID` payments snapshot `creditedMinor: 0n`.
  - Refunding or disputing a `DEPOSIT`/`CHANGE` voids open `PENDING` `BALANCE` payments and best-effort expires their Stripe Checkout sessions.
- **Final Balance Checkout (`APPROVED -> PAID` + Frozen `Order` Handoff):**
  - `startBalanceCheckout` (`src/lib/custom-orders/deposit-checkout.ts`) + `prepareBalancePayment` (`src/lib/payments/customOrderDepositRuntime.ts`) strictly enforce `PaymentSettings` (`onlinePaymentsOpen()`), full transactional `verifyApprovedProofBinding` (including two-sided `front`/`back` check and `REOPENED` check), live `balanceDueMinor` under `DesignRequest` lock, `shipping_address_collection: { allowed_countries: ["US"] }`, deterministic `custom-balance:<paymentId>` idempotency, and tokenless `/custom/deposit-return?result=balance-paid`.
  - `StripeWebhookService.ts`: locks `DesignRequest` first (no AB-BA deadlocks, fresh `wasVoid`, zero `tx.order.delete`), posts balanced `CUSTOM_BALANCE` ledger (`STRIPE_CLEARING`, `PLATFORM_PRODUCT_REVENUE`, `SHIPPING_REVENUE`, `TAX_PAYABLE`), creates frozen `Order` (`TBO-...`), transitions `DesignRequest -> PAID` (`orderId`), logs `BALANCE_PAID` with `approvedProofFingerprint` + `approvedProofSha256s`, or flags `LATE_BALANCE_NEEDS_REVIEW` + `LATE_PAYMENT_REVIEW` email without corrupting state.
  - Multi-step partial & full `BALANCE` refunds/lost disputes use telescoping pro-rata `buildCustomOrderBalanceRefundPostings` across `TAX_PAYABLE`, `SHIPPING_REVENUE`, and `PLATFORM_PRODUCT_REVENUE` (reading authoritative `CUSTOM_PAYMENT` ledger postings), and gate linked `Order` status updates on matching `stripeCheckoutSessionId` (`W4B-C3`).
- **Bilingual Customer & Admin UI:** `/r/[token]` renders `payBalanceAction`, `DEPOSIT_CONFIRMING_TEXT` while awaiting webhook, and `orderNumberSentence` once paid (EN + VI `"bạn"` voice); `/adm/admin/custom-orders/[id]` displays linked `Order` badge.

### Founder deploy steps (in order)
1. **Verify target database (read-only):**
   ```bash
   node --env-file=.env.local node_modules/prisma/build/index.js migrate status
   ```
   Confirm `0000`–`0027` applied and `0028_custom_order_payment_credits` pending.
2. **Apply additive migration `0028`:**
   ```bash
   node --env-file=.env.local node_modules/prisma/build/index.js migrate deploy
   ```
3. **Environment variables:** No new Vercel environment variables needed. Online payments stay **OFF** by default.
4. **Push & merge PR:** Push `feat/wave-4b-balance-handoff` and merge into `main` with **"Create a merge commit"**.

### Rollback
Revert the Wave 4b merge commit on `main` (or toggle `PaymentSettings` to `OFF`). The additive `DesignRequestPaymentCredit` table remains safely unused without a DB restore.

---

## Wave 4a (TB-M05a): Custom Order Deposits, Proof `sha256` Binding & Zero-Sum Stripe Settlement (23 Dec 2026)

Branch: `feat/wave-4a-deposits-proofs` (stacked on `feat/wave-2-discovery-filters` @ `7cd111c`). Independent adversarial review: `docs/WAVE4A_DEPOSITS_PROOFS_REVIEW.md` (4 Critical, 4 High, 5 Medium, 4 Low found; **all 16 actionable findings fixed with regression tests**; `W4A-L2` documented for Wave 4b; verdict **GO**).

### What changed
- **Zero new migrations required:** Reuses existing `DesignRequestPayment`, `DesignProof.sha256`, `LedgerTransaction`/`LedgerPosting` (`INV-009` zero-sum trigger + `R-204` immutability trigger), and `PaymentSettings` (`OFF | TEST | LIVE`).
- **Custom & Personalized Deposit / Change-Deposit Checkout:**
  - Pure domain use cases in `src/lib/custom-orders/deposit-checkout.ts` (`startDepositCheckout`, `startChangeDepositCheckout`, `cancelPendingChange`) + Prisma/Stripe adapter in `src/lib/payments/customOrderDepositRuntime.ts` (outside `src/lib/custom-orders/` boundary, using `toStripeUnitAmount` BigInt-to-int conversion without `Number(*Minor)`).
  - Strictly gated on live `PaymentSettings` (`onlinePaymentsOpen()`): `workflowDeps(paymentsOpen = false)` and `submitPersonalizedDeps(paymentsOpen = false)` fail closed by default, and all 10 page/action/runtime callers pass `await customOrderPaymentsOpen()`.
  - Deterministic Stripe idempotency keys (zero timestamps), `payment_method_types: ["card"]`, fail-closed `inspectSession` (`open | complete | expired | error`), atomic `attachCheckoutSession` with concurrent-tab convergence + losing-session expiry.
- **Tokenless Stripe Return Route (`W4A-C1`):** `src/app/custom/deposit-return/route.ts` + sealed `HttpOnly` cookie (`DEPOSIT_RETURN_COOKIE` in `src/lib/custom-orders/upload-ticket.ts`). Stripe `success_url` / `cancel_url` and `WebhookEvent.payloadJson` NEVER receive `/r/[token]`; the return handler decrypts and clears the cookie with `Cache-Control: private, no-store`, `Referrer-Policy: no-referrer`, and `X-Robots-Tag: noindex`, then 303-redirects to `/r/[token]`.
- **Proof `(proofId, version, sha256)` Binding (`APR-004`):** `proofSetFingerprint()` in `src/lib/custom-orders/workflow.ts` binds customer proof approvals to the exact canonical set of `(id, version, side, sha256)` hashes. Both `approveDesignAction` and `approveDesign` fail closed on missing/malformed/stale fingerprints; `verifyApprovedProofBinding` verifies approved-or-later status, latest `DESIGN_APPROVED` newer than any `REOPENED`, matching version/checksums, and no newer superseding proof version.
- **Zero-Sum Ledger & Hardened Stripe Webhook Settlement (`INV-009`):**
  - `src/lib/services/LedgerService.ts`: `buildCustomOrderDepositPostings` (`STRIPE_CLEARING +` / `PLATFORM_PRODUCT_REVENUE -`), `buildCustomOrderDepositRefundPostings` (`STRIPE_CLEARING -` / `PLATFORM_PRODUCT_REVENUE +`, netting revenue back to `0n`), and dispute hold/release postings (`STRIPE_CLEARING` ↔ `DISPUTE_RESERVE`).
  - `src/lib/services/stripe/StripeWebhookService.ts`: settles `custom_order_deposit` on `checkout.session.completed` & `checkout.session.async_payment_succeeded` (including late `VOID` payments into ledger + `LATE_DEPOSIT_NEEDS_REVIEW` without corrupting dead/superseded requests), handles cumulative multi-step partial refunds, and handles full custom-order `charge.dispute.*` holds/releases/losses.
- **Bilingual Private Order Page (`/r/[token]`):** Wired `payDepositAction`, `payChangeDepositAction`, `cancelPendingChangeAction`, `DEPOSIT_CONFIRMING_TEXT` (when returning before webhook commit), independent Cancel Change Request button, and `"bạn"` Vietnamese voice parity.

### Founder deploy steps (in order)
1. **Database:** No new migrations (`0000`–`0027` already applied on Neon production). No migration command needed.
2. **Environment variables:** No new Vercel environment variables needed. Online payments remain **OFF** by default (`PaymentSettings.mode = OFF`).
3. **Push & merge PR:** Push `feat/wave-4a-deposits-proofs` and merge into `main` with **"Create a merge commit"**. Confirm both `verify` and `playwright-e2e` CI jobs are green.
4. **Optional `TEST`-mode smoke check (only when ready to test Stripe):**
   - In `/adm/admin/finance/payments`, switch `PaymentSettings` to `TEST` (confirm Stripe test keys + test webhook secret are configured), and enable Deposits in `/adm/admin/custom-orders/settings`.
   - Create a `TEST —` custom request, send a quote, click **Pay deposit** on `/r/[token]`, verify Stripe Checkout URL has `/custom/deposit-return` (never `/r/[token]`), complete with Stripe test card `4242...`, confirm webhook settles `DesignRequestPayment -> PAID`, posts a zero-sum `CUSTOM_DEPOSIT` ledger entry, and advances request to `IN_DESIGN`.
   - Upload & send a proof, approve it on `/r/[token]`, verify `DESIGN_APPROVED` event records `proofVersion` + `proofFingerprint` + `proofSha256`.
   - Switch `PaymentSettings` back to `OFF` when done testing.

### Rollback
Revert the Wave 4a merge commit on `main` (or toggle `PaymentSettings` back to `OFF` in `/adm/admin/finance/payments` to disable checkout immediately without a deploy). No database changes were introduced.

---

## Wave 2 (Stage 2a-3): Public Discovery, Multi-Facet Filters, Bilingual Search & Verse Picker (23 Dec 2026)

Branch: `feat/wave-2-discovery-filters` (stacked on `feat/wave-1-artist-works` @ `7ca8a11`, which is stacked on Wave 0b `7097cc5` and Wave 0a `e3deee1` — merging `feat/wave-2-discovery-filters` brings Wave 0a, Wave 0b, Wave 1, and Wave 2 together). Independent review: `docs/STAGE_2A3_DISCOVERY_REVIEW.md` (1 High, 7 Medium, 5 Low found and **all 13 fixed with regression tests**; 0 open High/Medium/Low).

### What changed
- **Additive migration `0027_artwork_attributes`:** Adds `DesignAttribute` (`designId`, `shape`, `artworkColors`, `searchTextNormalized`, `confirmedBy`, `confirmedAt`) with `CHECK` constraints, `ON DELETE CASCADE`, btree index on `shape`, and GIN index on `artworkColors` (modeled in `prisma/schema.prisma`). Safe if code deploys before the migration (`loadDesignAttributes` holds off 60s on missing `0027`, infers shape from stored catalog image dimensions, and folds bilingual search text live).
- **Deterministic pixel-math color extractor (ZERO AI):** `src/lib/catalog/artworkColors.ts` + `suggestArtworkColorsFromImageBytes` in `src/lib/catalog/artworkAttributeStore.ts` downsample to 64×64 RGBA via `sharp` and classify into 8 curated editorial buckets (`black`, `red`, `gold`, `blue`, `green`, `white`, `earth`, `multicolor`). Zero AI calls touch artist artwork.
- **Diacritic-insensitive bilingual search & multi-facet filters:** `src/lib/catalog/shopSearch.ts` (linear token match, zero dynamic `RegExp`, bounded 80-char query / 8 tokens, `"Phuc Loc Tho"` ↔ `"Phúc Lộc Thọ"`, `"thu phap"` ↔ `"Thư pháp"`), `src/lib/catalog/shopFilters.ts` (collection, style, artist, shape, `?color=` / `?artwork-color=`, size, hide-under-2-options rule), and `src/components/catalog/ShopFilterBar.tsx` (Stitch tokens, `min-h-11` targets, mobile drawer, always-visible removable active filter pills, `/vi` locale-preserving search & language switching).
- **New landing pages & SEO hygiene:** `/shop/wall-art`, `/shop/counter-display`, and `/shop/style/[style]` (strict art-list lookup so DB glitches never return 404). Filtered permutations and empty landing pages emit unfiltered canonical `alternates` + `robots: { index: false, follow: true }`; `src/app/sitemap.ts` includes only non-empty format/style landings.
- **Homepage repositioning (`src/app/page.tsx`):** Updated hero (*"Art by Artists. Made for You."* / *"Tác phẩm từ Nghệ sĩ. Chế tác cho Bạn."*) plus **Browse by Format** (Wall Art / Counter Display) and **Meet the Artists** spotlight using `loadVisibleArtists()`.
- **Personalize form Verse Library picker:** `PersonalizeForm`, `personalize-form.ts`, and `submit-personalized.ts` now offer an optional curated `LIBRARY_VERSES` picker (validating strictly against `LIBRARY_VERSES`, rejecting freeform `verseText`, and snapshotting bilingual `libraryVerseText` into `verseText` so Admin & Studio always display the chosen verse).

### Founder deploy steps (in order)
1. **Verify target database (read-only):**
   ```bash
   node --env-file=.env.local node_modules/prisma/build/index.js migrate status
   ```
   Confirm the host matches Neon production (`neondb`), with `0026_artist_work_submissions` and `0027_artwork_attributes` pending (or `0027` only if Wave 1 was already applied).
2. **Apply additive migrations (`0026` + `0027`):**
   ```bash
   node --env-file=.env.local node_modules/prisma/build/index.js migrate deploy
   ```
3. **Environment variables:** No new Vercel environment variables needed. Online payments remain OFF by default.
4. **Push & merge PR:** Push `feat/wave-2-discovery-filters` and merge into `main` with **"Create a merge commit"**. Confirm both `verify` and `playwright-e2e` CI jobs are green.
5. **Post-deploy hand checks (English & Vietnamese):**
   - Open `/shop` and `/vi/shop`: search without diacritics (e.g. `phuc loc`, `thu phap`), click facets, verify active filter pills clear cleanly, and toggle the language switch (`Tiếng Việt` / `English`) confirming active filters stay in the URL.
   - Open `/shop/wall-art`, `/shop/counter-display`, and a style page `/shop/style/<slug>`: verify layout, Stitch tokens, and empty-state CTAs.
   - Open `/` and `/vi`: verify the *"Art by Artists. Made for You."* hero, **Browse by Format** cards, and **Meet the Artists** section.
   - Open a Personalized template (`/shop/design/<slug>/personalize`): verify the optional Verse Library dropdown displays localized occasion labels and bilingual preview.
   - Review the new Vietnamese copy in `src/i18n/vi.ts` (`home.*`, `shop.*`, `personalizeForm.*`).

### Rollback
Revert the Wave 2 merge commit on `main`. The additive `DesignAttribute` table remains safely unused in PostgreSQL without any database restore.

---

## Wave 1 (Stage B): Artist self-serve works, moderation queue & R2 LIVE royalty guard (23 Dec 2026)

Branch: `feat/wave-1-artist-works` (stacked on `fix/wave-0b-hygiene` @ `7097cc5`, which is stacked on `chore/claude-harness` @ `e3deee1` — merging `feat/wave-1-artist-works` brings Wave 0a, Wave 0b, and Wave 1 together). Independent review: `docs/STAGE_B_WORKS_REVIEW.md` (3 High, 6 Medium, 3 Low found and **all fixed with regression tests**; 0 open High/Medium).

### What changed
- **Additive migration `0026_artist_work_submissions`:** Adds `ArtistWorkSubmission` and `ArtistWorkSubmissionEvent` only (no existing table altered, no `DROP`). Safe if code deploys before the migration (`/studio/works` shows unavailable notice; `/adm/admin/artists/works` names migration `0026`; storefront unaffected).
- **Interim `LIVE` \$0-royalty guard (`R2`):** `src/lib/payments/artistRoyaltyGuard.ts`, wired into `addCatalogItemToCartAction`, `CheckoutService` (cart + direct checkout), Vietnamese `payRefusalText`, and `/shop/design/[slug]` (shows Request This Design instead of Buy Now dead-end in `LIVE`). Refuses artist-owned `0n`-licence items in `LIVE` mode until Wave 6 introduces a real `RoyaltyPolicyVersion`; `TEST` mode and Thi Bút's own designs remain open.
- **Artist Portal (`/studio/works`, EN + VI `"bạn"` voice, `noindex`):** Artists create drafts, upload private original artwork + hand-made proof (capped at 4 MB / sharp re-encoded with EXIF stripped / pixel-bounded), read and accept the versioned hand-made & non-exclusive declaration, submit for review, and withdraw at any time (withdrawing an approved work pauses/hides its linked `Design` without affecting past orders; withdrawing or declining an unapproved work deletes its private files). Closed-set notice/error query codes prevent spoofed banners.
- **Admin Moderation Queue (`/adm/admin/artists/works`):** Admin inspects private originals & proofs (`/api/admin/artists/works/[id]/file`), sees artist confirmation and visibility status, and decides with optimistic revision lock (`Approve`, `Request changes`, `Decline`). Approval creates a display `CatalogImage` (`<= 2000 px`), lossless `ORIGINAL` print variant, `DesignProvenance`, and `DesignUpload` via `src/lib/catalog/publishArtistWork.ts` as a `PAUSED` draft, flipping to `PUBLISHED` only inside `markApproved`'s atomic transaction (with FK-safe rollback on conflict/failure). Zero AI paths touch artwork or proofs.

### Founder deploy steps (in order)
1. **Verify target database (read-only):**
   ```bash
   node --env-file=.env.local node_modules/prisma/build/index.js migrate status
   ```
   Confirm the host matches Neon production (`neondb`) and `0000`–`0025` are applied with `0026_artist_work_submissions` pending.
2. **Apply additive migration `0026`:**
   ```bash
   node --env-file=.env.local node_modules/prisma/build/index.js migrate deploy
   ```
3. **Environment variables:** No new Vercel environment variables needed. Online payments remain OFF by default.
4. **Push & merge PR:** Push `feat/wave-1-artist-works` and merge into `main` with **"Create a merge commit"**. Confirm both `verify` and `playwright-e2e` CI jobs are green.
5. **Post-deploy hand checks (English & Vietnamese):**
   - Sign in as an invited artist at `/studio` and `/vi/studio` → open **Works / Tác phẩm** → create a draft (`TEST — ...`), upload an artwork + proof (<= 4 MB each), accept the declaration, and submit.
   - Sign in as Admin → `/adm/admin/artists` → **Submitted works** → verify private artwork and proof images load → test Request Changes or Approve (as draft), then withdraw/clean up your `TEST —` record.
   - Review the new Vietnamese Studio Works copy in `src/i18n/vi.ts`.

### Rollback
Revert the Wave 1 merge commit on `main`. The two additive tables (`ArtistWorkSubmission`, `ArtistWorkSubmissionEvent`) remain safely unused in PostgreSQL without any database restore.

---

## Wave 0a & Wave 0b: Claude agent harness + security/copy hygiene (23 Dec 2026)

Branches: `chore/claude-harness` (Wave 0a, `e3deee1`) and `fix/wave-0b-hygiene` (Wave 0b, stacked on Wave 0a — merging `fix/wave-0b-hygiene` brings both). Independent review: `docs/WAVE_0B_REVIEW.md` (0 High, 0 open Medium; `W0B-M1` and `W0B-L1` fixed with regression tests).

### What changed
- **Wave 0a (`chore/claude-harness`):** Single-source `CLAUDE.md`, four Claude Code agents (`thibut-developer`, `thibut-auditor`, `thibut-tester`, `thibut-release-guard`), five domain skills under `.claude/skills/`, `.claude/settings.json`, post-edit ESLint hook, and `tests/agent-harness.test.ts`.
- **Wave 0b (`fix/wave-0b-hygiene`):**
  - **SEC-M6 (`errorSummary`):** Wrapped all remaining raw error console logs across `src/` (including `StripeWebhookService.ts` per `W0B-M1`) with `src/lib/security/log-safe.ts`, pinned by a balanced-paren scanner in `tests/wave-0b-hygiene.test.ts`.
  - **SEC-M2 (Daily retention cron):** Extracted `runRetentionSweep()` (`src/lib/retention/retentionSweep.ts`) and registered Inngest cron `daily-retention-sweep` (`30 8 * * *` UTC) in `src/app/api/inngest/route.ts`. The manual admin "Delete expired files" button calls the same pass.
  - **SEC-L1 (Same-site origin check):** Added `sentFromThisSite(headers)` after `assertAdminApi()` on all 7 older admin write routes (`fonts`, `gallery`, `calligraphy/benchmark`, `studio/glyphs`).
  - **SEC-L7 + W0B-L1 (Ownerless cart/session refusal):** Refuses ownerless carts and personalization sessions unconditionally in cart creation, checkout viewing (`checkoutLoader.ts`), and checkout execution (`CheckoutService.ts`).
  - **SEC-L10 (Server-side admin wrappers):** Converted `/adm/admin/fonts` and `/adm/admin/ai/calligraphy` into async Server Component pages calling `await requireAdmin()` before rendering their client components.
  - **Language switch query preservation:** Rewrote `LanguageSwitch.tsx` to read query params via Next.js 16 `useSearchParams()` inside `<Suspense>`, preserving `?design=`, `?product=`, `?size=`, and filters while `safeQuery()` strips secret-looking keys.
  - **How It Works copy:** Wired `/how-it-works` to `await onlinePaymentsOpen()` so Ready-Made shows request-based wording while payments are OFF, and aligned Custom Design step 3 to promise a quote first (both English and Vietnamese `"bạn"` voice).
  - **CI (`HF-M3`):** Added `NODE_ENV=development npm run db:seed:keepsakes` to the `playwright-e2e` job in `.github/workflows/ci.yml`.

### Founder deploy steps (in order)
1. **Database:** No schema or migration changes (`prisma/migrations/` untouched). No migration command needed.
2. **Environment variables:** No new Vercel environment variables needed. Online payments remain OFF by default.
3. **Merge PR:** Push `fix/wave-0b-hygiene` and merge into `main` with **"Create a merge commit"**. Confirm both `verify` and `playwright-e2e` CI jobs are green.
4. **Inngest Cloud sync (SEC-M2):** After Vercel deploys, check the Inngest dashboard for your production app and verify `daily-retention-sweep` (`30 8 * * *` UTC) appears in the synced function list (click Sync if needed). The manual "Delete expired files" button in `/adm/admin/custom-orders` works regardless.
5. **Post-deploy hand checks (English & Vietnamese):**
   - Open `/how-it-works` and `/vi/how-it-works` (with payments OFF): verify the Ready-Made card describes ordering by request (no cart / Buy Now wording) and Custom Design step 3 promises a quote first. Review the new Vietnamese wording in `src/i18n/vi.ts` (`how.buyNameClosed`, `how.buyStepsClosed`, `how.buyNoteClosed`, `how.customSteps[2]`) to confirm tone.
   - Open `/custom/request?design=salon-qr-counter-sign` (or any live slug) and click the language switch (`Tiếng Việt` / `English`): confirm `?design=...` stays in the URL.
   - Visit `/adm/admin/fonts` and `/adm/admin/ai/calligraphy` signed out (confirm refused/redirected) and signed in (confirm page loads and actions work).

### Rollback
Revert the Wave 0b merge commit on `main` (pure code rollback; no database changes or env vars to undo).

---

# Earlier hand-off (7 Dec 2026)

A wrap-up of the work done with Claude from mid-November to 7 December 2026, written so the
project can be picked up later by the founder or anyone else. Each feature has its own plan and
review document in this folder; this page says where to look and what is still open.

## Corrections from the security audit (15 Dec 2026)

Read `SECURITY_AUDIT_2026-12-15.md` first. It corrects two statements in this note:

- **`main` on GitHub is not the old code.** `origin/main` is at `52391dc` (pull request 2,
  merged 30 Nov) and already contains admin sign-in, custom orders, the private link and the
  old Studio's API routes. Only the local `main` branch on the Mac is stale. Which commit
  Vercel serves as production must be checked in Vercel.
- **Stripe and Resend values exist.** The Mac's `.env` holds a LIVE-mode Stripe secret key, a
  live publishable key, a webhook secret and a Resend key (names and kinds checked, values
  never displayed). `npm run dev` loads that file, so local checkout would create real,
  chargeable payment sessions. Roll those keys and use test keys locally.

## Fixes after the audit (15 Dec 2026): what to do, in order

Details: `SECURITY_AUDIT_2026-12-15.md`, section "Fixes from the security audit", and the
independent review `SECURITY_FIXES_REVIEW_2026-12-15.md`.

**1. Close the old Studio's open services on the live site.** Branch
`fix/close-legacy-endpoints` is two commits on top of GitHub's `main`. It needs no migration
and no setting, and changes nothing a customer can see.

```
cd ~/thibut
git push -u origin fix/close-legacy-endpoints
```

Open a pull request into `main` on GitHub.

- Merge it with **"Create a merge commit"**. Not "Squash and merge", not "Rebase and merge":
  `feat/design-help` already contains these two commits themselves, and only a merge commit
  lets it merge cleanly later (squash or rebase gives conflicts in three security files).
- Judge it on the **`verify`** check (typecheck, lint, unit tests, build). The browser check
  ("Playwright") may already be red on `main`: its Buy Now test needs catalog data that the
  job does not load. Look at the last run of that job on `main`; if it is red there too, it is
  not a reason to hold this fix. It has not been fixed here, because it could not be shown
  that the seed script makes it pass in that job.
- Until step 2 is deployed, `main` has no payments switch: cart checkout works whenever a real
  Stripe key is loaded on production. Keep a test key (or none) there until then.

**2. Push the main work.**

```
git push -u origin feat/design-help
```

**3. Migrations: know which database before you run anything.** Every command below acts on
the database that `DATABASE_URL` and `DATABASE_URL_UNPOOLED` in the Mac's `.env.local` point
at. The code cannot tell whether that is the live database, and the audit could not either
(SEC-M1). Check it yourself first; this command changes nothing and prints the database name
and host on its first lines:

```
node --env-file=.env.local node_modules/prisma/build/index.js migrate status
```

Compare that host with the one Neon shows for your production database. If it is not the
database you mean to change, stop and fix `.env.local` first.

Two migrations were rewritten after they were first written. `migrate deploy` never runs an
applied migration again, so check each database once (Neon, SQL Editor, on that database):

```sql
SELECT table_name, column_name FROM information_schema.columns
WHERE table_name IN ('DesignUpload', 'PaymentSettings')
  AND column_name IN ('sizes', 'sizesChosen', 'environment', 'id');
```

| It lists | Meaning | Do |
|---|---|---|
| nothing | Neither 0017 nor 0018 has been applied there | Go on to `migrate deploy` |
| `DesignUpload.sizes` (and `id`) | 0017 is the current version | Go on |
| `DesignUpload.sizesChosen` | The first version of 0017 was applied | Before `migrate deploy`, run the first block below |
| `PaymentSettings.environment` | 0018 is the current version | Nothing to do for 0018 |
| `PaymentSettings.id` | The first version of 0018 was applied (it was never given to you to run, so this is unlikely) | Run the second block below, then `migrate deploy` |

```sql
-- Only if DesignUpload.sizesChosen was listed. These two tables hold no customer data.
DROP TABLE IF EXISTS "DesignUploadEvent";
DROP TABLE IF EXISTS "DesignUpload";
DELETE FROM "_prisma_migrations" WHERE migration_name = '0017_uploaded_designs';
```

```sql
-- Only if PaymentSettings.id was listed. These tables hold no customer data.
DROP TABLE IF EXISTS "PaymentWebhookSkip";
DROP TABLE IF EXISTS "PaymentSettingsChange";
DROP TABLE IF EXISTS "PaymentSettings";
DELETE FROM "_prisma_migrations" WHERE migration_name = '0018_online_payments_switch';
```

Until 0018 is in a database, online payments there are simply off (the site works). Then:

```
node --env-file=.env.local node_modules/prisma/build/index.js migrate deploy
npx prisma generate
npm test
```

`migrate deploy` applies every migration not yet applied to that one database (0011 to 0018
only add tables). Each database (production, and any separate one for previews or the Mac)
needs it once. Apply it to a database before deploying `feat/design-help` to the site that
uses it.

**4. Online payments are OFF** until switched on in Admin, Finance, "Online payments".

- The switch is kept **per environment**: production, preview, development (the Mac). The
  page says which one you are editing. Switching the Mac to Test does not touch production.
- While off, a design page shows its sizes and prices with "Request This Design" in place of
  Buy Now, and nothing can be added to the cart.
- To test checkout: put Stripe **test** keys in the Mac's `.env.local` (or on a Vercel
  preview), switch that environment to Test, tick the confirmation.
- Live works only on Vercel production with a live key.
- Payments, refunds and disputes that Stripe reports are recorded whatever the switch says.

**5. The Mac's present `.env` holds a live key.** With it the site refuses checkout and says
so on the admin dashboard and in the server log. That is intended. Roll that key and use test
keys on the Mac.

## Artist area, stage A2 (20 Dec 2026): studio sign-in, profile changes, agreement

What it is: `PHASE2_PLAN.md`, section 15. It was independently reviewed on 20 Dec 2026: no
serious defect, and the points found are fixed (same section, "After the review").

Migration `0025_artist_studio` was **changed in place** for those fixes. That is safe only
because it has not been applied to any database. If you already applied it, stop and say so
before going on.

The Mac's `.env.local` and the live site use the same database. So `migrate deploy` run on
the Mac IS the production migration: there is no second database to migrate later.

**Your steps, in order**

1. Make the studio's secret. In Terminal:

   ```
   openssl rand -hex 32
   ```

   Do not paste the result into a chat.
2. In Vercel, Settings, Environment Variables, add `ARTIST_SESSION_SECRET` for
   **Production** with that value. It must not be the same as any other secret, key or
   token of the site: the studio stays closed if it is, and admin says so.
   Optional, for the Mac: add the same name with a different value to `.env.local`.
3. Check the database, then apply the migration:

   ```
   cd ~/thibut
   node --env-file=.env.local node_modules/prisma/build/index.js migrate status
   node --env-file=.env.local node_modules/prisma/build/index.js migrate deploy
   npx prisma generate
   ```

   `migrate status` should show one migration waiting: `0025_artist_studio`. If it shows
   more, or none, stop. `npx prisma generate` reads no database; do not skip it.
4. Push the branch:

   ```
   git push origin feat/design-help
   ```

   Pushing alone does not change the live site.
5. On GitHub, open a pull request from `feat/design-help` into `main`. Merge it with
   **"Create a merge commit"** (not "Squash and merge", not "Rebase and merge"). Vercel
   deploys `main` after the merge.
6. After Vercel finishes, redeploy once if you added the secret after the merge.

Either order is safe. Code before the migration: the studio says it is not open and admin
names the migration. Migration before the code: nothing uses the new tables.

**Before inviting a real artist**

- Confirm the artist's email address with them by another channel (a call, Zalo, in
  person). Whoever reads that mailbox can sign in as the artist.
- In Vercel, Settings, Environment Variables, check that `UPSTASH_REDIS_REST_URL` and
  `UPSTASH_REDIS_REST_TOKEN` are both set for Production (the names only; do not copy the
  values anywhere).
- Changing `ARTIST_SESSION_SECRET` later signs every artist out. They sign in again with a
  new code; nothing else is lost.

**Invite the first artist**

1. Admin, Artists: the page must show no "Artist studio:" note. A note names what is
   missing (the secret, email, or the migration).
2. Open the artist. In **Studio access**, check the address (filled in from their
   application), choose the language, press **Invite to the studio**.
3. The artist opens the link in the email, types their address, and types the code they
   receive.

**What to test** (use a second email address of your own on a test artist)

- An address that was never invited gets the same answer and no email.
- A wrong code five times: the right code then fails too. Ask for a new one.
- Ask for a code twice within a minute: one email only, and the first code still works.
- Use up three codes with wrong tries: sign-in for that artist is paused for 24 hours, you
  get one email, and the artist's admin page shows "Sign-in is paused until ..." with
  **Clear lock**. Press it: the artist can ask for a code again.
- Open a profile change in admin, then send a different picture from the studio, then
  press Approve on the page you had open: nothing is approved and the page tells you to
  reload.
- Sign in, then press **Suspend studio access** in admin: the studio page signs out on the
  next click.
- Open `/adm/admin` in the artist's browser: it asks for the admin sign-in.
- Send a profile change and a picture. The public page does not change.
- Admin, Artists, **Profile changes**: correct, press Approve. The public page changes and
  an email arrives. Send another and Decline it with a note.
- Account: accept the agreement. The artist's admin page shows the version and date.
- Open `/vi/studio`: the same in Vietnamese.

**Emails this stage sends**: the invitation, the sign-in code, "your change is published",
"about the profile change you sent", and to you "an artist's sign-in was paused" (no code
and no address in it). All need `RESEND_API_KEY`. A code is never shown in
admin or in a log; if email is not set up, nobody can sign in, and admin says so.

**The hand-made confirmation**: an artist's admin page now says who recorded it (the
applicant, the artist in the studio, or you). If you untick it and save, that is written
down with the date, and the artist accepting the agreement in the studio does NOT tick it
again: the page then shows "withdrawn by you on (date); the artist has since accepted
version (X) on (date)". Tick it yourself to restore it.

**Old sign-in rows** (requests and tries older than 48 hours; dead codes and ended sessions
older than 30 days) are deleted a few at a time when anyone asks for a code, and when you
press **Delete expired files** on the Custom orders page.

**Known limits**

- Someone who knows an artist's address can pause that artist's sign-in for 24 hours by
  using up three codes. You are emailed and **Clear lock** ends it. Nothing is exposed.
- Many requests for one address in the same instant are all refused, the artist's own
  included; a minute later it works again.
- A proposed picture file can be left behind in private storage only if the database or
  the storage fails in the middle of a save. It is never public. Nothing removes such a
  file yet.

**Still open**: commission rule, payout minimum, holding period, and the tax treatment of
paying artists in Vietnam (a tax professional). The agreement summary promises none of them.

## Artist area, stage A1 (20 Dec 2026): lists, filter, applications

The plan for the whole artist area is in `PHASE2_PLAN.md`, section 13; what this stage
built is in section 14. In short:

- **Artists is always in the menu** (Shop, Artists, How It Works), and the footer has
  "Apply as an artist".
- **Two lists you manage**: Admin, Artists, **Styles & specialties**. They start as
  calligraphy, painting, illustration and wall art, t-shirt design, logo and signage.
- **The Artists page has a filter** by style and by specialty, with addresses such as
  `/artists/style/calligraphy` and `/artists/specialty/t-shirt-design`.
- **Artists can apply** at `/artists/apply` (and `/vi/artists/apply`).
- **Admin, Artists, Applications**: read each application and its sample pictures, then
  Approve, Decline or Mark as spam.

**Rules the site now keeps**

- An application is not an account. Approving it creates a **hidden** artist and no
  sign-in. You still press "Show on the site" yourself.
- The applicant's three ticks (drawn by hand with no AI; rights held and a non-exclusive
  licence; automated translation checked by a person) are stored with their date and exact
  wording. On approval they become the artist's recorded confirmation, so you do not tick
  the box again. Keep the email exchange as your written record all the same.
- Sample pictures are private. Only you, signed in to admin, can open them. They are never
  shown on the site and never sent to an AI service.
- A style or specialty that an artist or a work uses cannot be deleted. Hide it instead.
  Its address word also stays, because the page may have been shared.
- A work needs at least one style before it can be published. A specialty is optional.
- Sample pictures are kept 30 days after you decide an application (approved or declined),
  then removed: a few each time Admin, Artists, Applications is opened, and the rest when
  you press "Delete expired files" in Custom Orders. "Remove the sample pictures" on the
  application removes them sooner. Spam removes them at once.

**Changed after the independent review (20 Dec 2026, same day)**

- **A switch: "Accept artist applications".** Admin, Artists, Applications, at the top. Off:
  `/artists/apply` says applications are not open and nothing sent to it is stored;
  applications already received are untouched. Each environment (the live site, a preview,
  your Mac) keeps its own position, with a history of changes. It is ON by default, and it
  needs migration `0024_artist_application_switch` before it can be saved.
- **The applicant hears from you when you approve.** Approve now sends a short email in the
  applicant's language: the application was accepted, you will write again about the next
  steps and how to sign in, nothing of theirs is published yet, and no sale is promised.
  If email is not set up, the notice after approving tells you to write to them yourself
  before pressing "Show on the site".
- **The first confirmation email says "Hello," only.** It goes to whatever address was
  typed in the form, which nobody has checked, so it no longer carries the typed name or
  anything else the sender wrote.
- **If an approval stops half way** (the page says "This approval did not finish"), press
  **Finish approval** on the application. Do not add the artist by hand: the button uses the
  artist that was already made and creates one only if there is none.
- **Caps.** One network address: 3 an hour and now also 5 a day. One email address: 2 a
  day. All together: 40 a day, not counting applications you marked as spam (so marking
  junk as spam frees the room for real applicants).
- **An uploaded picture belongs to one thing only.** A picture sent with an application
  cannot also be sent with a custom request, or the reverse, and each form now accepts only
  pictures uploaded from that same form. For customers nothing changes. A custom request or
  Personalize form left open across the deploy still works; an application form does not
  exist before this deploy.
- **The rights sentence is the same promise in both languages**: "I will license it" /
  "tôi sẽ cấp phép". Nobody had ticked the earlier wording.
- **If the styles cannot be read for a moment**, the admin now says so and does not draw an
  empty tick list (saving one would have removed an artist's styles), and a filtered
  Artists page shows the error page, never "no artists".

**To put it live, in this order** (`.env.local` is the live database; never use plain
`npx prisma migrate …`, which reads the old unused one):

```
cd ~/thibut
node --env-file=.env.local node_modules/prisma/build/index.js migrate status
```

Read what it lists as not yet applied before going on:

- If you have **not** yet applied the artist profiles: `0021_artist_profiles`,
  `0022_artist_picture_file`, `0023_art_lists_and_applications` and
  `0024_artist_application_switch` (four).
- If you **have** applied 0021 and 0022: `0023_art_lists_and_applications` and
  `0024_artist_application_switch` (two).
- If you already applied 0023 as well: only `0024_artist_application_switch` (one).
- Anything else in the list: stop and ask before running the next command.

```
node --env-file=.env.local node_modules/prisma/build/index.js migrate deploy
npx prisma generate
git push origin feat/design-help
```

Then merge `feat/design-help` into `main` on GitHub as before, and let Vercel deploy.

Migration 0023 only adds eight new tables, six starting values and copies of the styles
already stored. Migration 0024 only adds two new tables (the switch and its history). Neither
changes an existing table. Without 0024 applications are simply open and the switch cannot
be saved. The site works if the code is deployed before
the migration: it then shows no styles, the filter row is absent, `/artists/apply` says
applications are not open yet, and the admin pages say which migration to apply.

**After the deploy, check**

1. The header shows Shop, Artists, How It Works, in English and under `/vi`.
2. `/artists` opens and shows the "Apply as an artist" invitation.
3. Admin, Artists, Styles & specialties lists three styles and three specialties.
4. `/artists/apply` shows the form. Send one test application with one sample picture.
5. Admin, Artists, Applications shows it, with the picture. Press "Mark as spam" to clear it.
   The same page shows "Accept artist applications: On". Press "Stop accepting
   applications", reload `/artists/apply` (it says applications are not open), then turn
   it on again.
6. `/artists/style/calligraphy` opens (it says nobody is listed yet until a shown artist
   has that style); `/artists/style/nothing` is "not found".
7. Open an existing artist in admin and check the ticked styles match what they had.

**Settings** (names only; set them in Vercel, Production)

| Name | Needed for | Without it |
|---|---|---|
| `RESEND_API_KEY` | The applicant's confirmation, acceptance and decline emails | No email is sent; applications are stored and the admin page says so. After approving, write to the applicant yourself |
| `CUSTOM_ORDERS_NOTIFY_EMAIL` | Your notice that an application arrived | No notice; look in Admin, Artists, Applications |
| `ANON_SESSION_SECRET` | Sample pictures (upload tickets) and the per-address cap | No picture upload (links only); in production the form refuses to send |
| `BLOB_READ_WRITE_TOKEN` | Storing sample pictures | No picture upload; the form asks for links instead |

These are the same four the custom request form already uses; nothing new is needed.

**Known limits of this stage**

- The form uses the same hidden anti-script field as the custom request form. A browser
  add-on that fills hidden fields would make an application vanish without an error (the
  sender sees "received"). This is the existing form's behaviour too.
- Artists cannot sign in yet. That is stage A2.
- The caps are counted and then the application is stored, so several sends in the very same
  instant can go one or two over a cap. The limit on tries (20 an hour per address) bounds
  it. Closing it fully would need a database lock around the one public write; it was left
  out on purpose.
- **Before online payments are switched on** (stage D), two older pieces of code need a
  look: the earnings row written per paid item (`StripeWebhookService.ts`, noted earlier),
  and the paused Studio's "creator artwork derivative" (`src/lib/ai/visual-provider.ts`),
  the one older path that sends a design's picture to an image service. Today it is refused
  for every catalog and artist design by the design's own policy, and
  `tests/artist-work-no-ai.test.ts` pins that; when the Studio is revived or removed, wire
  the artist guard (`artistWorkAiRefusal`) into it or delete it.

## Artist profiles (19 Dec 2026, step 2a-2 of the phase 2 plan)

Thi Bút can now carry work by artists. You create each artist in admin; an artist has no
sign-in. Nothing changes on the site until you add an artist and switch them to "shown".

**What is new**

- **Admin, Artists** (new item in the sidebar): a list of artists, a form to add one, and a
  page per artist with their profile, picture or seal, a "Show on the site" switch and their
  works.
- **Catalog, Buy Now, upload form:** a "Made by" list (the shop itself, or one of your
  artists). For an artist's work the form also asks for the art style and a private proof
  picture.
- **Each design in Catalog:** an "Artist and proof" block to choose or change the artist,
  the art style and the proof picture.
- **On the site:** `/artists` lists the artists you show; `/artists/<name>` is one artist's
  page (the address they share). An artist's design says "By <artist>", carries the mark
  "Hand-made artwork, reproduced", has an "About the artist" card and "More from <artist>".
  The header and footer always show "Artists" (changed in stage A1, 20 Dec).
- **Search engines:** the artists' pages are in the sitemap, with structured data (a person
  and their work). No price, rating or review is claimed there.

**Rules the site now keeps**

- An artist is shown only after you tick "The artist confirmed in writing that every work
  is made by hand by them, with no AI generation, and that they hold the rights to it and
  license it to Thi Bút non-exclusively." Keep the artist's written confirmation, and make
  sure it says all three things. Hand work includes drawing by hand on a tablet.
- An artist's design is published only with that confirmation, an art style and a proof
  picture. Until then "Publish" says what is missing.
- **Unticking the confirmation and saving** hides the artist and, at the same moment, every
  design of theirs that is shown in the shop. The notice says how many. Ticking it again
  does not put them back: you publish each one again by hand.
- Only artwork you **upload in Catalog, Buy Now** can be given to an artist. A Studio
  sample or one of the shop's own samples cannot (it may be AI-made), so it can never carry
  an artist's name and the hand-made statement.
- The **address word** of an artist cannot be changed while the artist is shown, because
  the artist has shared that address. Hide the artist first; old links then stop working.
- The proof picture is private: only you, signed in to admin, can open it ("View proof").
  It has no public address.
- An artist's picture is public only while the artist is shown. It is kept as one file of
  its own (address `/artist-picture/<id>`), not among the catalog's pictures: see "Fixes
  after the review" below.
- **An artist's artwork is never sent to an AI service** (the image files and the proof
  pictures; the image services of the keepsake editor take no catalog design and no picture
  at all). **An artist's text can be drafted** (your decision of 19 Dec, evening: Thi Bút
  provides the translation for its artists): "Translate to Vietnamese" is offered for an
  artist's design title and description, and for the artist's bio on the artist form. One
  press sends only those words, never the name, the artwork or the proof, and fills a draft
  you read before saving. Nothing is translated by itself. It needs `GEMINI_API_KEY` in
  Vercel Production, like the Translate button on your own designs.
- **Tell artists.** The invitation or the written agreement should say that Thi Bút may use
  an automated translation tool on their titles, descriptions and bio, and that a person
  reads the result before it is published.
- **Wording.** The Vietnamese hand-made wording is "vẽ tay" (your choice, 19 Dec): the mark
  reads "Tác phẩm vẽ tay, in lại theo đơn".
- **In the upload form, choose "Made by" first.** It is now the first field. The server
  decides from it whether the title and description may be sent for a draft translation,
  so choose the artist before typing anything. If a design already had Vietnamese text
  when you gave it to an artist, the notice reminds you to read that text again and check
  that it still suits the artist's work.
- After **"Replace image"** on an artist's design, the form reminds you to store a new
  proof picture if the artwork itself changed.
- "For your records only" on the artist's form (tax form on file, payout note) never
  appears on the site.
- Hiding an artist removes their page and their name from their designs; the designs stay
  published as plain designs. Nothing is ever deleted.

**To put it live, in this order** (`.env.local` is the live database; plain
`npx prisma migrate …` reads `.env`, the old unused one, so never use that form):

```
cd ~/thibut
node --env-file=.env.local node_modules/prisma/build/index.js migrate status
node --env-file=.env.local node_modules/prisma/build/index.js migrate deploy
npx prisma generate
git push origin feat/design-help
```

1. `migrate status` should list exactly two as not applied: `0021_artist_profiles` and
   `0022_artist_picture_file`. If it lists anything else, stop. (If you already applied
   0021, it lists only 0022: that is fine.)
2. `migrate deploy` adds two new tables (`ArtistDetail`, `DesignProvenance`) and then one
   column on `ArtistDetail` (where an artist's picture file is kept). No existing table
   and no existing row is changed.
3. No seed and no fill script for this step.
4. Push, then merge `feat/design-help` into `main` on GitHub.

The order is safe either way: if the code is live before the migration, the site shows no
artist and Admin, Artists says the migration is missing; nothing else is affected.

**Fixes after the review (19 Dec 2026, evening)**

An independent review of this step found no serious defect and nine smaller ones. All are
fixed in the commit after `dcc102d`; the rules above already describe the result. The two
that matter most:

- **Unticking the confirmation left designs on sale.** Fixed: the same save hides them.
- **An artist's picture could be deleted by the clean-up of unused catalog pictures.** The
  first build kept the picture among the catalog's pictures, where a picture with no design
  is removed after an hour. Any older copy of the code (an older branch on the Mac, an old
  preview deployment) would have removed it, because old code knows nothing about artists.
  Fixed for good: an artist's picture is now one file in its own private folder, with no
  row in the catalog's picture table, so that clean-up, in this code or any older code,
  can never select it. **It is now safe** to open admin on older code even when artists
  have pictures. One caution remains: do not add an artist's picture from code older than
  this fix (commit `dcc102d` itself); such a picture would be stored the old way and would
  disappear within the hour. If an artist's picture ever shows as the first letter of
  their name again, store the picture once more.

Also from the review, for later (step 2c, **before online payments are turned on**): the
old marketplace code in `src/lib/services/stripe/StripeWebhookService.ts` (around line
731) writes a `CreatorEarning` row for every paid item whose design has a creator. With
payments off it never runs. Now that designs can belong to artists, that code must be
read and brought in line with the share rule before Stripe is switched on.

**How to add your first artist**

1. Admin, **Artists**, "Add an artist": name, Vietnamese spelling of the name, bio in both
   languages (type both, or type the English and press "Translate to Vietnamese" for a
   draft of the Vietnamese, then read it), art styles, city and country, website and
   other pages (full `https://` addresses), and tick the hand-made confirmation once you
   have it in writing. Press "Add artist (hidden)".
2. On the artist's page, add their picture or seal ("Store picture").
3. Admin, **Catalog, Buy Now**, "New Buy Now design from an image": **first** choose the
   artist under "Made by" (the first field), then the art style and the proof picture (a
   photo of the original or of the work in progress); then the title, category, artwork
   and sizes. Type the Vietnamese title and description, or press "Translate to Vietnamese"
   for a draft and read it. Leave "Publish now"
   unticked the first time.
4. Open the design in the list below, check it, and press "Publish".
5. Back on the artist's page, press **"Show on the site"**. Open `thibut.com/artists` and
   the artist's own page, in English and under `/vi`.

**Check by hand after deploying**

1. `thibut.com/artists` opens (an empty, friendly page until an artist is shown) and no
   longer jumps to the home page.
2. The header shows no "Artists" link until an artist is shown; within a minute of showing
   one it appears.
3. A hidden artist's address (`/artists/<name>`) says "not found".
4. Signed out, `thibut.com/api/admin/catalog/designs/<any id>/proof` says "not found".

## Phase 2 plan, and the shop moved under /shop (19 Dec 2026)

The plan for phase 2 (Vietnamese artists, the shop, partners, filters, the pricing page) is
in `docs/PHASE2_PLAN.md`. Its first step is built:

**What moved**

| Page | New address | Old address |
|---|---|---|
| All designs | `/shop` | new |
| Collections and categories | `/shop/personal`, `/shop/business`, `/shop/living`, `/shop/<collection>/<category>` | `/personal`, `/business`, `/living` |
| One design, and its Personalize form | `/shop/design/<slug>` | `/design/<slug>` |
| Cart, checkout, checkout result | `/shop/cart`, `/shop/checkout`, `/shop/checkout/success` | `/cart`, `/checkout` |
| Verses | `/verses` | `/verse-library` |

- **Old links keep working.** Every old address redirects permanently to its new one, in
  English and under `/vi`, with its query string (`next.config.ts`). That covers the Facebook
  post, anything Google has seen, links inside emails already sent, and Stripe sessions
  opened before the deploy.
- **Not moved:** `/`, `/custom` and the request forms, `/orders`, the information pages,
  and the customer's private order link `/r/<token>`.
- **Menu:** the header is Shop and How It Works. The collections are on the Shop page, the
  home page and in the footer; Verses and Partners are in the footer.
- **Artists link:** shown by itself while at least one artist is shown (since step 2a-2,
  the section above). `/artists` is the list of artists and no longer redirects.
- **Sitemap:** now lists `/shop` and every design a shopper can open from a list.
- **Where addresses are written:** `src/lib/shop-paths.ts`. A test fails if a page writes a
  shop address by hand.

**No migration, no seed.** If the Vietnamese fill from the 18 Dec section ("bạn") has not
been run with `--apply` yet, run it first, or stored design descriptions keep "quý khách".
Then push `feat/design-help` and merge to `main`. Deploy at a quiet hour: a Personalize or
Vietnamese request form left open across the deploy must be reloaded before it can be sent,
and what was typed in it may be lost.

**On the Mac:** the development server keeps a list of the site's pages in `.next`. If
`npx tsc` or `npm run dev` complains about `src/app/design` or `src/app/cart` after pulling
this, stop the server, delete the `.next` folder and start it again.

**Check by hand after deploying**

1. `thibut.com/design/salon-qr-counter-sign` lands on `/shop/design/salon-qr-counter-sign`.
2. `thibut.com/vi/personal` lands on `/vi/shop/personal`.
3. `thibut.com/shop` shows the three collections and all designs, in both languages.
4. `thibut.com/shop/anything` says the page is not found.
5. `thibut.com/sitemap.xml` lists the design pages.
6. A private order link (`/r/…`) from an earlier request still opens.

## Vietnamese voice: "bạn" everywhere (18 Dec 2026, evening)

**Decision (founder).** The Vietnamese shop addresses the customer as "bạn" on every page,
form, message and email. Until now transactional pages said "quý khách" and browsing pages
said "bạn", so one order showed both. His audience data shows mostly 25 to 44 year olds.

**What changed.** Wording only, Vietnamese only. No promise changed in meaning (deposit,
refund, approval, photo use, quote, timing): the form of address and the politeness words
around it moved, nothing else.

- "quý khách" is "bạn"; "Xin quý khách …" is "Vui lòng …"; the email greeting "Kính chào
  quý khách," is "Chào bạn," ("Chào {name}," with a name). "Chúng tôi" stays.
- Files: `src/i18n/vi.ts`, `src/lib/custom-orders/customer-text.vi.ts`,
  `src/lib/catalog/vietnameseReference.ts` (eight design descriptions),
  `src/lib/keepsake-editor/block-view.ts` (the two captions under the block picture).
- `tests/vietnamese-voice.test.ts` fails if the formal form comes back in any customer sentence.
- The four reading lists (`docs/LANGUAGE_VERSIONS_*_TEXT.md`) were not rewritten; each has a
  note at its top. The current wording is in the code files above.

**Text already stored in the database.** The eight sample designs' Vietnamese descriptions are
stored in the database, so the live design pages keep the old "quý khách" wording until you
run the fill. It replaces a stored description only while it still reads word for word as
the earlier reviewed wording (`src/lib/catalog/vietnameseSuperseded.ts`) and was written for
the English the design still has. Anything you typed or corrected in admin is left alone,
and a second run finds nothing to do. `.env.local` is the live database.

```
cd ~/thibut
node --env-file=.env.local --import ./scripts/test-loader.mjs scripts/fill-vietnamese-text.ts
node --env-file=.env.local --import ./scripts/test-loader.mjs scripts/fill-vietnamese-text.ts --apply
```

The first line only lists what it would write (expect up to eight designs, each
"update earlier wording: description"). The second stores it. The keepsake seed does the same
if you run that instead. No migration.

**Requests already made.** Nothing is rewritten. A request records the version of the
consent wording its customer ticked; the Vietnamese wording has a new version
(`vi@2026-12-18#e800499205ec4963` in `src/lib/custom-orders/consent-text.ts`) and requests
made under the old one keep the old one in their record. Their private page and emails use
the current sentences in the request's language, as before. A Vietnamese form left open in a
browser across the deploy is asked to reload and send again (the existing rule when wording
changes); nothing is lost but the customer presses Send twice.

## Made-to-order design pages, and fixes after the review (18 Dec 2026)

Commit on `feat/design-help`, not pushed. **No migration and no seed are needed.**

**Why.** A post about the salon counter sign sent visitors to
`/vi/design/salon-qr-counter-sign`. They found no price, no sizes, and the sentence "This
design is being updated; please check back or request a Custom Design." That sentence showed
on every Personalized design whose own form cannot be opened yet (the four seeded Personalized
samples: their template has no project file).

**What such a page shows now**, in English and Vietnamese:

- "Made to order for you", then **"From $49.00"**. The amount is the lowest price among the
  sizes of the design's product in your price list (Catalog, Products & Prices). Nothing is
  typed into the code: change the list and the line follows. With no priced size it says
  "Price on request".
- The sizes with their real dimensions and single-sided prices, to read (nothing to pick or
  buy there), and "List prices by size, single-sided. Your quote confirms the price for your
  piece."
- "What happens next", three steps: "Send your details", then the Quote step and the Review
  and approve step **word for word from the Custom Design page**, so the promises about the
  quote, the deposit and approval are still written once.
- One button, "Request This Design" / "Yêu cầu mẫu này", to the request form with the design
  attached (it stays under `/vi` on a Vietnamese page), and "Asking is free. We reply by email
  with a quote."
- The sample-picture note and the "Material and finish" line are unchanged.

New sentences for you to read (the only ones written for this; `src/i18n/en.ts` and `vi.ts`,
section `design`, and `requestPage`): `madeToOrderTitle`, `listPriceNote`, `nextStepsTitle`,
`sendDetailsStep`, `requestFreeNote`, `chosenDesignLabel`, `chosenDesignNote`.

**The request form opened from a design** (`/custom/request?design=<slug>`) now says at the
top which design the request is about (picture and name), and its first two fields start on
that design's own collection and category (the salon sign starts on Business, Business
Signage, not Personal, Wedding). The customer can change both; what the form posts and what
the server checks are unchanged.

A design whose Personalize form does work (a complete template) is unchanged, and so are Buy
Now designs, uploaded designs, the cart and payments.

**Fixes from the independent review of 17 December's three commits:**

- **Hide always works (L1).** "Hide from the shop" on the Buy Now tab changes only the two
  fields that hide a design. It can no longer be refused because the design's category was
  deleted or for any other rule of a save. Publishing still follows every rule.
- **Material line after a database hiccup (L6).** Only a missing table (migration 0020 not
  applied) pauses the read for a minute. Any other failure is logged and the next page reads
  again.
- **Stale translation (L5).** If you change the English title or description after pressing
  "Translate to Vietnamese", the note under the button says the Vietnamese may no longer
  match. It only says so: nothing is translated again and Save is not blocked.
- **The release switch's comment (L7)** in `src/i18n/release.ts` is tidied.
- **This page (M2):** the section below on the Vietnamese order path, and two stale lines.

Not changed, waiting for your decision: the words "laser engraved" / "khắc laser", and whether
a Buy Now design must have a material before it can be published.

## The custom order path in Vietnamese: released (17 Dec 2026, commit `e50fbd4`)

On your instruction ("now") the `request` section is released. On `/vi` these now read in
Vietnamese:

- the custom request form and its "received" page;
- the Personalize form and its "received" page;
- photo upload and form error messages;
- the customer's private order page (`/r/<token>`): status, quote, deposit and consent
  wording;
- the custom-order emails to the customer. Emails to you stay in English.

**Requests made before the release stay in English**, pages and emails: a request keeps the
wording its customer was shown and ticked.

The Vietnamese text is in `docs/LANGUAGE_VERSIONS_B_TEXT.md`. These sentences carry your
promises (deposit, refund, approval, photo use); it was released before you had read them line
by line, so read them when you can.

**To hold it back again:** in `src/i18n/release.ts`, remove `"request"` from
`RELEASED_VI_SECTIONS`, commit, push and deploy. Those pages and emails then read in English
again, on `/vi` too. No migration either way.

## Buy Now tab, and "Translate to Vietnamese" (17 Dec 2026, evening)

Commit on `feat/design-help`, not pushed. **No migration is needed**: the sizes an uploaded
design is sold in were already stored (table `DesignUpload`, migration 0017), Vietnamese text
uses the table of migration 0011, and the translate log uses the table of migration 0014. All
three are already applied to the live database.

**The tab.** Admin, Catalog now reads: Products & Prices, **Buy Now**, Designs, Categories.

- Buy Now holds the upload form ("New Buy Now design from an image") and, below it, only the
  uploaded designs: picture, title, category, the sizes it is sold in with their prices,
  material and finish, and Published or Hidden. Open one to publish or hide it, change its
  title, description, Vietnamese text, category, material and sizes, or replace its image.
  Nothing can be deleted; "Hide from the shop" removes nothing.
- New in the upload form: tick boxes for the product's sizes, each with its real dimensions
  and its price from Products & Prices, and the print check beside each. At least one must be
  ticked, and the server checks that every ticked size belongs to that product. A design has
  no price of its own.
- A design is saved **hidden** unless you tick "Publish now".
- The Designs tab no longer has the upload form (it links to Buy Now) and lists every design
  that is not an uploaded one. "Add a design from pictures already on the site (advanced)"
  stayed there.

**Translate to Vietnamese.** This is the one case in which an AI service writes text; you
changed the rule for it on 17 December. Beside the Vietnamese title and description there is
a button. One press sends only the English title and description in that form to Google and
fills the two Vietnamese fields as a draft marked "Draft translation: read it before saving."
Nothing is stored and nothing reaches a customer until you press Save. It never runs by
itself. No customer text and no picture is ever sent. Limits: 6 presses a minute, 40 in 24
hours. The full statement is at the end of `docs/ORDER_AUTOMATION_PLAN.md`.

- **Setting needed (name only):** `GEMINI_API_KEY`, in Vercel for **Production** (and in
  `.env.local` on the Mac). It is the same key "Generate background" uses; there is no new
  setting. Without it the button says translation is not set up and nothing is sent; typing
  the Vietnamese by hand works as before. It is not one of the settings the site needs to
  start.
- Do not set `GOOGLE_GENAI_DEBUG` anywhere: with it the button refuses, as the background
  generator does.
- The model's name is written once (`GOOGLE_TEXT_MODEL` in
  `src/lib/design-help/translate.ts`). It has not been tried against Google from here (no
  outside call was made): the first press on the live site is the test. If Google refuses the
  model name, the button says so and nothing else is affected.

**The shop, uploaded designs only.** Under Buy Now the page says "Sold as is. This piece is
made exactly as shown, with no changes." ("Bán đúng như mẫu. Sản phẩm được làm đúng như hình,
không chỉnh sửa."), and the "Custom Design With Your Photos" link is not shown there. Only
the ticked sizes are offered. Other designs are unchanged.

**While online payments are off** nothing about buying changed: an uploaded design's page
shows its sizes and prices, the "sold as is" note, and the existing "Request This Design"
link in place of Buy Now, as every Buy Now design does today. The Buy Now button appears when
you switch online payments on.

After pushing: merge to `main` as before. Then, on the live site, upload one design on the
Buy Now tab, press "Translate to Vietnamese" once, read the draft, save, and look at the
design's page in English and in Vietnamese.

## Material and finish per design (17 Dec 2026)

Founder's decision: a piece is made one of three ways, depending on the design: **resin**,
**acrylic with a UV print**, or **acrylic, engraved**. The shop no longer says every piece is
resin.

What changed:

- **Each design has a "Material and finish"**: Resin, Acrylic UV printed, Acrylic engraved, or
  Not set. You choose it in admin: on the **Buy Now** tab in "New Buy Now design from an image"
  (the upload form moved there on 17 Dec), and on the **Designs** tab in "Add a design from
  pictures already on the site" and in each design's own form. The rules
  are in `src/lib/catalog/materialFinish.ts`.
- **The design's page shows one line**, in English and Vietnamese: "Material and finish: Clear
  acrylic, UV printed". A design with none says "Material and finish: Confirmed before your
  piece is made".
- **General wording is neutral**: "clear keepsake" / "kỷ vật trong suốt", made "in resin or
  acrylic depending on the design" (home page, collection titles, Custom Design, How It
  Works, Support, About, the site's default title and description).
- **The seeded products are renamed for customers**: "Clear Keepsake — Rectangle" and
  "Tabletop". Their addresses, SKUs and the constants in the code keep the word "resin"
  (`resin-keepsake-rectangle`): only displayed text changed.
- **The ten samples**: the four brush-calligraphy blessings are set to Acrylic engraved; the
  memorial portrait, the two photo keepsakes and the salon QR sign to Acrylic UV printed; the
  wedding blessing and the parents tribute are left Not set.

**Migration 0020 (`0020_design_material`)** adds one new table, `DesignMaterial`. It alters no
existing table and changes no row. It is a table of its own, not a column on `Design`, so the
site keeps working if the code goes live before the migration: every design page then shows
the "confirmed before your piece is made" line, and admin says the choice is available after
the database update.

**Commands, in order.** `.env.local` is the database the live site uses. Do not use plain
`npx prisma migrate ...`: that reads `.env`, an old database nothing uses.

```
cd ~/thibut
node --env-file=.env.local node_modules/prisma/build/index.js migrate status
node --env-file=.env.local node_modules/prisma/build/index.js migrate deploy
npx prisma generate
node --env-file=.env.local --import ./scripts/test-loader.mjs scripts/seed-keepsakes.ts
```

1. `migrate status` should list one migration not yet applied: `0020_design_material`. If it
   lists anything else, stop and ask.
2. `migrate deploy` applies it.
3. `npx prisma generate` reads no database. The seed needs it to know the new table.
4. The seed, run again, does three things here and is safe to repeat: it renames the two
   seeded products where they still read exactly as first seeded (English, and the stored
   Vietnamese when nobody changed it); it sets the material and finish of the eight samples
   above where a design has none; and it leaves everything else that already exists as it is. It prints
   "Product wording updated: ..." and "Material and finish: set on N designs that had none."
   A choice you make in admin is never replaced. (One limit: if you set one of those eight
   samples back to "Not set" in admin, a later run of the seed sets it again.)
5. `scripts/fill-vietnamese-text.ts` is not needed for this change.
6. Then push `feat/design-help` and merge it into `main` as before.

Until step 4 has run, the live site still shows the old product name and description on
design pages ("Crystal-Look Resin Keepsake — Rectangle ..."), because that text is stored in
the database.

Not changed, for you to know:

- The reading lists `docs/LANGUAGE_VERSIONS_L1_TEXT.md`, `_L2_TEXT.md` and `_A_TEXT.md` still
  show the old sentences for the lines reworded here.
- About: "Made by Hand / Each piece is cast by hand" became "Made One at a Time / Each piece
  is made individually, to order", and the check "Cast by hand" became "Made one piece at a
  time", because a UV print or an engraving is not cast. Change it if you want other words.
- The samples' own descriptions were not changed. The four blessings still say the gold
  finish is confirmed with the customer before making, which agrees with the new line.
- Admin Studio's "Save as sample" does not ask for the material; choose it on the design
  afterwards.

## Bàn Thờ group under Living (15 Dec 2026)

**What was added.** Nine subcategories under the existing Living collection (no fourth
collection, no change to the menu), with the founder's own names:
Di Ảnh / Memorial Portraits, Bàn Thờ Gia Tiên / Ancestral Altars, Bàn Thờ Phật / Buddhist
Altars, Bàn Thờ Công Giáo / Catholic Altars, Lư Nhang / Incense Burners, Bình Hoa / Flower
Vases, Đèn Thờ / Altar Lamps, Bộ Đồ Thờ / Altar Sets, Phụ Kiện Thờ Cúng / Altar Accessories.
And one sample design in Memorial Portraits: "Memorial Portrait — Clear Keepsake" /
"Di Ảnh — Kỷ vật trong suốt", picture `public/keepsakes/altar-memorial-portrait.webp`.

**How it reaches a database.**
- Migration `0019_altar_categories` (data only) adds the nine to a database that already has
  Living, where each address is free. This follows "Faith & Blessings" in migration 0008,
  because the seed installs a collection's categories only once and never again.
- The seed adds the sample design and stores the Vietnamese text. It creates only what is
  missing and changes nothing that exists.

**The founder's steps**, after the migration steps above, against the database you intend:

```
node --env-file=.env.local node_modules/prisma/build/index.js migrate deploy
node --env-file=.env.local --import ./scripts/test-loader.mjs scripts/seed-keepsakes.ts
```

**What the shop shows afterwards.** Only Memorial Portraits appears on the storefront (a
category shows once it has a published design). The sample is a Personalized design: it is
created with its template switched on but with no project file and no sizes, so its page
shows it as made to order (since 18 Dec: a starting price, the sizes and a "Request This
Design" button; it used to say "This design is being updated"); it can never be bought
as shown. To offer "Personalize with your photo", open the design's template in Admin,
Catalog, Designs, upload a keepsake project file with a photo block and choose sizes.

**To know.**
- The custom request form lists every active subcategory of a collection as an occasion,
  stocked or not, so Living now offers 19 there, including altars, lamps and vases. Hide
  the ones you do not take requests for in Admin, Catalog, Categories.
- The title avoids naming a material ("crystal", "pha lê"), because the material is not settled.
- Not verified: the migration has never been applied to a database, the seed has not been
  run, and no page was seen in a browser.

## One-minute summary

- Everything built is on the branch `feat/design-help`. It contains all earlier branches.
- Nothing has been merged into `main`. The public site (production) still runs the old code.
- The newest work has been checked by type check, lint, automated tests and an independent
  code review, but most of it has NOT been tried in a browser, and no real payment, AI image
  or email has been sent through it.
- No physical product has been made or sold yet.

## Getting the code safe and running

```
cd ~/thibut
git push -u origin feat/design-help            # not pushed yet: the only copy is on this Mac
node --env-file=.env.local node_modules/prisma/build/index.js migrate deploy
npx prisma generate
rm -rf .next
npm test
npm run dev
```

- Migrations 0004 to 0019 are in the repo (0019 adds category rows only). 0011 to 0018 add new tables only. Apply migrations
  before deploying code that needs them (each feature also fails soft without its table).
- `npm test`: on the Mac everything should pass. In Claude's Linux sandbox nine tests fail for
  missing image libraries; those are not real failures.
- GitHub CI runs on pull requests into `main`. Its last known state: the lock file and CI
  settings were fixed; one run failed downloading a Google font (re-run it).

## Branches

| Branch | State |
|---|---|
| `feat/design-help` | Everything. Local only: push it. |
| `feat/language-versions` | Pull request open; three small commits not pushed (superseded by pushing `feat/design-help`). |
| Earlier `feat/*` branches | All contained in the two above. |
| `backup/studio-samples-before-rewrite` | Local backup from a history rewrite. Never push; delete once `feat/design-help` is safely on GitHub. |
| `main` | Old marketplace code. Production deploys from here. |

Do not merge into `main` until the "Before going live" list below is done: production refuses
to start without Stripe keys, and there is no "requests only" mode yet.

## What was built, and where it is written down

| Area | State | Read |
|---|---|---|
| Keepsake editor (Prepare Films) | Built; used by the founder | `KEEPSAKE_EDITOR_PLAN.md` |
| Admin-only sign-in at `/adm/admin` (password, authenticator, recovery codes) | Built; works | `AUTH_MOVE_PLAN.md` |
| Removal of Printful and Supabase | Done (steps 1 to 3) | `ADMIN_CLEANUP_PLAN.md` |
| Custom orders: request form, admin queue, quotes, proofs, private link `/r/<token>` | Built (Phase 1a). Deposits and payment NOT built | `CUSTOM_ORDER_PLAN.md` |
| Personalized tier (template plus customer photo) | Built; untested end to end | `CUSTOM_ORDER_PLAN.md`, `PERSONALIZED_TEMPLATES_REVIEW.md` |
| Admin Studio sample builder, image sizes for web and print | Built | `CUSTOM_ORDER_PLAN.md` ("As built" sections) |
| Category management, size dimensions | Built | `CATEGORY_MANAGEMENT_NOTES.md` |
| Storefront clean-up after the UI audit | Partly done (footer, Support, empty categories, phone design page) | chat audit of 29 Nov; commit `8d4c05c` |
| Request opens in Studio and editor | Built | `REQUEST_TO_STUDIO_REVIEW.md` |
| Vietnamese version under `/vi` with the globe switch | Shop, information pages and the request path all released (the request path on 17 Dec 2026; see "The custom order path in Vietnamese: released") | `LANGUAGE_VERSIONS_PLAN.md`, `LANGUAGE_VERSIONS_CHECKLIST.md` |
| AI background generator, own-background upload, upscale (in the editor) | Built; never run against a real service | `ORDER_AUTOMATION_PLAN.md` |
| "New Buy Now design from an image" (Catalog, Designs): upload one finished artwork and it becomes a Buy Now design as it is, hidden until published, sold only in the sizes switched on for it: by itself only where the artwork's shape matches the size, otherwise by the founder's choice per size (whole artwork with a margin, or filled and trimmed, which the shop says beside the size). It covers that one picture: the same upload is the shop's picture and the print file. A separate "display picture" upload (a different picture for the shop than the one printed) is NOT built | Built 12 Dec and fixed after its review the same day (`UPLOADED_DESIGN_REVIEW.md`); needs migration 0017, which was changed in place by the fixes and has not been applied anywhere; never run against a database, storage or a browser | `CUSTOM_ORDER_PLAN.md` ("As built: Buy Now design by upload", with the founder's steps in order) |
| "Show on block" in the editor (the design on a plain clear block, drawn by our own code; sample and proof pictures) and the "Sample design" / "This is your design" wording | Built 7 Dec and fixed after its review the same day (`SHOW_ON_BLOCK_REVIEW.md`); never seen in a browser | `ORDER_AUTOMATION_PLAN.md` ("As built: Show on block", "Fixes after review") |

## Switches in the code

| Switch | Where | Now |
|---|---|---|
| Vietnamese sections | `src/i18n/release.ts` | foundation, shopping, info and `request` all released (`request` since 17 Dec 2026) |
| Deposits | `DEPOSIT_PAYMENT_BUILT` in `src/lib/custom-orders/settings.ts` | false (payment not built) |
| Google 4K images | `GOOGLE_4K_ENABLED` in `src/lib/design-help/providers.ts` | false |
| Admin address | `ADMIN_BASE_PATH` in `src/lib/admin-path.ts` | `/adm/admin` |
| Online payments | Admin, Finance, Online payments (database, migration 0018; one position per environment) | Off (default); Test or Live need a matching Stripe key |
| Old Studio services | `src/lib/security/legacy-api-paths.ts` | three closed, three admin only; direct purchase and old add-to-cart closed |

## Settings (names only; values live in `.env` / `.env.local` on the Mac and in Vercel)

Database (`DATABASE_URL`, `DATABASE_URL_UNPOOLED`), `ADMIN_SESSION_SECRET` and four other signing
secrets, `BLOB_READ_WRITE_TOKEN`, `GEMINI_API_KEY`, `FAL_KEY`, `OPENAI_API_KEY`; not yet set:
Stripe keys, `RESEND_API_KEY`, `NEXT_PUBLIC_APP_URL`. Never set `GOOGLE_GENAI_DEBUG` (it prints
the Google key). Vercel does not see the Mac's `.env`: add what the preview needs there.

## Security items still open (do these first)

1. Replace the Gemini API key: it was shown in full in a screenshot on 4 Dec.
2. Reset the admin authenticator (`scripts/create-admin.ts --reset-authenticator`): its setup
   key and recovery codes were pasted into a chat in November.
3. Revoke the old Printful API key: it is in the git history (commit `fabb491`), which is on GitHub.
4. Confirm the GitHub repository is private.
5. Delete the empty duplicate `FAL_KEY=` line in `.env`.

## Not built

- Payments: deposits, change deposits, balance checkout (needs Stripe test keys). When the order webhook is built it
  must re-check a design made from an uploaded image (its size still on, its picture not replaced since the checkout was
  opened) and flag the order when not: see "Payments note" in `CUSTOM_ORDER_PLAN.md`, "As built: Buy Now design by upload".
- Deleting a design or a draft. Catalog, Designs lists uploaded drafts older than 30 days that were never published.
- "Requests only" launch mode (Buy Now off).
- Flattened single-image and white-ink export for a UV printer (`ORDER_AUTOMATION_PLAN.md`, part 1).
- Remove background on customer photos (part 2; waits on a consent sentence and counsel).
- Translation batch C: shop order emails, Pay button reasons, return from Stripe.
- "Upload sample picture" in Catalog (still not built after 12 Dec, except as follows: "New Buy Now design from an image"
  uploads the artwork of a new Buy Now design, and that one picture is both shown and printed; it does not add a second
  picture, such as a photo of the finished piece, to a design). There is no upload for a design's shop pictures: they are files in the site's public
  folder, named on the design in Catalog, Designs. "Download sample picture" (Show on block) makes the file; someone who
  deploys the site still has to place it. Not built in the review fix (7 Dec): it needs its own store, checks and admin
  page, which is not a contained change.
- Checking where an attached proof came from. The request records the stored file's content hash and what was approved;
  nothing checks that a proof was made by "Download proof picture".
- The rest of the UI audit: one real product photo to set beside the sample pictures, size comparison picture, shorter request
  form in steps, "Use this verse" buttons, a quote form for business partners.

## Decisions waiting for the founder

Claude's suggested answers are in the chat of 6 Dec. The founder has not confirmed them.

- Vietnamese wording: read `LANGUAGE_VERSIONS_L1_TEXT.md`, `_L2_TEXT.md`, `_A_TEXT.md` and
  above all the "Read these line by line" table in `_B_TEXT.md` before releasing `request`.
- "How It Works" says "Submit and pay", which contradicts the quote-first flow.
- AI tools: whether colour names sampled from a customer's photo may be sent; where background
  removal runs; daily limits.
- Catalog: simpler portrait-plus-calligraphy designs; the current sample image has a spelling
  error ("Trãi Ra") and a large logo.

## For counsel

Deposit and refund wording (what "cannot deliver" means, when work starts, refund timing, when a
request closes); whether "đặt cọc" carries a heavier meaning than "deposit"; Vietnamese consent
linking to English-only Terms; photo retention and telling customers; Terms and Legal pages that
still describe the old marketplace; the consent clause needed before any customer photo is sent
to an outside image tool.

## Before going live

1. Security items above.
2. One real piece made and photographed (plan: clear acrylic block, UV printed at a local shop).
3. Hand tests of request → Studio or editor → proof → private link, in a browser.
4. Email working (Resend) so customers receive their private link.
5. A "requests only" mode, or Stripe set up and payments built.
6. Production database migrated, then merge to `main`.

## Business notes from the review (30 Nov)

The idea is sound but unproven: no piece has been made or sold. Prove the product through a
local UV print shop before buying a printer; sell the first five by hand to people the founder
knows; narrow the launch to one occasion (parents and family); keep written costs and hours per
piece. Stripe can be opened as a sole proprietor; test keys need no verification.

## Working method used

Claude acted as lead: a developer agent built each piece from a written directive, a separate
reviewer agent read the commit and wrote a review document, fixes followed, and the founder
pushed and tested. Review fix rounds were not re-reviewed. Claude could not push to GitHub, run
a production build, reach the database, or call outside services, so anything described as
"unverified" in the plans has never been observed working.
