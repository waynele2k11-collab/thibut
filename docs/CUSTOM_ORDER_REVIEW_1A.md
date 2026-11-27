# Custom orders Phase 1a: security-first review (CO-R1)

Date: 2026-11-26. Reviewer: independent, read-only. Branch `feat/custom-orders-1a`, commits `69425d2` and `639b1e6` over base `302d404` (56 files, 11,635 added lines).

## 1. Scope

Everything in `git diff 302d404 HEAD`: the rule modules in `src/lib/custom-orders/`, the public form and upload route, the private link `/r/<token>`, the admin pages, actions and routes, migration `0005_custom_orders`, the seed change, `next.config.ts`, and the tests. Read alongside `docs/CUSTOM_ORDER_PLAN.md`, `docs/CUSTOM_ORDER_DECISIONS_2026-11-26.md`, `AGENTS.md` and the Next.js 16.3.0 docs shipped in `node_modules/next/dist/docs/` (headers, server actions, data security).

No code was changed. No database, network, dev server or build was used. `.env*` files were not read (only `.env.example`).

## 2. What was run

| Check | Result |
| --- | --- |
| Type check, `.next` excluded (temp tsconfig in `/tmp`) | Clean, exit 0 |
| `node --import ./scripts/test-loader.mjs --test 'tests/**/*.test.ts'` | 265 tests: 256 pass, 9 fail. **No assertion failure.** All 9 are environmental |
| ESLint on the changed `.ts`/`.tsx` files | Clean, exit 0 |
| Probe script 1 (pure modules) | Token, tickets, sizes, quote totals, deposit arithmetic, sniffing, form parsing with hostile input: all behaved as intended (details in section 7) |
| Probe script 2 (use cases on the repo's in-memory fakes) | Confirmed CO-M3, CO-M4 and CO-M5 below |

Suites that could not load here (missing Linux binaries for sharp, resvg or the Prisma engine): `calligraphy-ai-inngest`, `checkout-cart-studio`, `keepsake-admin-input` (its 5 tests pass, then the Prisma engine error fails the file), `next-tracks-features`, `print-master-fonts`, `security-auth`, `studio-ux-redesign`, `wysiwyg-regression`, and one test in `qa-audit-verification` (resvg). None is a custom-orders suite; all five `custom-orders*.test.ts` files pass in full.

## 3. Explicit statements

**(a) Can a customer photo, proof, quote or contact detail be reached without the admin session or the right token?** I found no path. Photos and references are served only by `GET /api/admin/custom-orders/[id]/files/[fileId]`, which calls `assertAdminApi` first and looks the file up inside that request's own rows. Proofs are served to customers only by `/r/<token>/files/<proofId>`, which re-resolves the token and serves only a proof of that request that was sent and not deleted. Storage is written with `access: "private"`, the browser never receives a storage address (the upload answer is a sealed ticket), and the pages use same-origin guarded URLs with `unoptimized` images. The one leak route for the token itself is CO-M2 (it can land in the server log).

**(b) Can anyone flood storage or the request table?** Storage and the `DesignRequestUpload` table: **yes**, see CO-H1. The `DesignRequest` table: no more than 20 rows a day when the shared rate-limit store is configured, but that same cap lets anyone shut the form for everybody (CO-H2), and without the shared store the cap is not enforced at all (CO-M1).

No Blocker was found. CO-H1 and CO-H2 should be fixed before the form is reachable by the public; `/custom` already links to it.

## 4. Findings

### High

**CO-H1. The public upload route can be used to fill the private store.**
`src/app/api/custom-requests/uploads/route.ts:44-49`, `src/lib/custom-orders/upload-file.ts:53`, `src/lib/custom-orders/runtime.ts:141-144`, `src/lib/custom-orders/workflow.ts:62,853-888`.
- The only limit before storing is 30 uploads per 10 minutes per IP address. There is no site-wide or daily cap on uploads or bytes.
- The per-page cap (16 images) is tied to an upload session, and a fresh session is handed out by every GET of `/custom/request`, unauthenticated and unlimited. It is also a read-then-write count, so parallel requests pass it.
- Nothing removes unclaimed images automatically. The only clean-up is the admin's "Delete expired files" button, which removes 25 orphans per press, and only after 24 hours.
- Each stored image may be up to 10 MB after re-encoding (`UploadService.MAX_UPLOAD_BYTES`), not 4 MB.

Scenario: one address sends 30 valid images every 10 minutes: 4,320 images and 4,320 `DesignRequestUpload` rows a day, several gigabytes, with no request ever submitted. Clearing one day takes 173 presses of the button. With a few rotating addresses the store's quota or bill is the only limit.

Fix: a site-wide cap on uploads per hour and per day (count and bytes) checked before storing; a per-IP daily cap; delete orphans from a scheduled job in larger batches (and shorten the window to a few hours, since tickets die after two); make the per-session count atomic or drop it in favour of the caps above.

**CO-H2. The "20 requests a day in all" limit lets anyone close the form for every customer.**
`src/app/custom/request/actions.ts:73-90`.
The site-wide bucket `custom-request-submit-all` is consumed by any form that passes the cheap schema parse, before `submitCustomRequest` runs its server-side checks. A form with an unknown size id, a dead ticket or an over-cap email is refused later but has already used one of the 20.
Scenario: 7 addresses (3 an hour each), or one address over 7 hours, send 20 schema-valid forms. Every real customer then sees "Too many requests from this connection" for up to 24 hours. Because the window slides, about one junk form every 72 minutes keeps the form shut permanently, and no row is written that the founder could notice.
Fix: count the site-wide bucket only after a request row is created; raise it well above expected volume and treat it as an alarm (email the founder) rather than a hard stop; add a challenge (Turnstile, already named in the plan) once it trips.

### Medium

**CO-M1. Every limit in this feature silently becomes per-instance memory without Upstash.**
`src/lib/security/rate-limit.ts:195-218,236-271` (module predates this work; the new code depends on it).
With `UPSTASH_REDIS_REST_URL`/`TOKEN` unset (both empty in `.env.example`), or on any Redis error, limits fall back to a `Map` in the serving process. On serverless hosting each instance has its own map, so the per-IP, per-day and site-wide limits in CO-H1 and CO-H2 are not really enforced. Off Vercel, the key comes from a client-supplied `x-forwarded-for`, or a random id when no header is present (no limit at all). I could not check the deployment's configuration.
Fix: in production refuse to start, or show a warning on the Custom Orders settings page, when the shared store is missing; fail closed for the upload route on a store error.

**CO-M2. The private link token can be written to the server log by the CSP report endpoint.**
`src/app/api/csp-report/route.ts:83-99,232`.
`sanitizeReportedUri` keeps origin and path of `document-uri`, and the handler logs it. For a violation on the customer's page the path is `/r/<token>`. Browser extensions trigger such reports routinely. Anyone who can read the logs can then open that customer's request, approve the design or accept a quote. The plan's rule "the token is never logged" is broken here, outside the new files.
Fix: in `sanitizeReportedUri`, replace anything after `/r/` (and `/r/<x>/files/...`) with a fixed marker; add a test.

**CO-M3. A failed reminder email kills the customer's link and nobody is told.** (Confirmed by probe.)
`src/lib/custom-orders/workflow.ts:788-808`.
`runUnpaidSweep` stores the new token hash and `reminderSentAt` first, then sends. If the mail service refuses (for example the Resend key is set but the domain is not verified), the old link is dead, the new one is discarded, the reminder is never retried, and the result only counts "reminders not sent". Probe: old token no longer resolves, `reminderSentAt` is set, no mail.
Fix: do not rotate the link for a reminder (reuse is impossible because only the hash is stored, so instead send first with a prepared token and store the hash only when the send succeeded), or on failure restore the previous hash and clear `reminderSentAt`.

**CO-M4. Replacing a design image before sending sends or approves the wrong set.** (Confirmed by probe on the fakes; real store by reading.)
`src/lib/custom-orders/workflow-store.ts:683-716` (`addProof`), `src/lib/custom-orders/workflow.ts:562-570` (`sendDesign`).
Uploading a second "front" while version 1 (front, or front and back) is unsent creates version 2 with the front only and leaves version 1 in place. `sendDesign` then checks "front and back exist" across all unsent versions but sends a single version, `unsent[0].version`.
- Real store (proofs ordered newest first): version 2 goes out, front only. A double-sided piece is sent and can be approved without its back (APR-002), and the approval records only the front image.
- Fakes used by the tests (insertion order): version 1 goes out, so the customer approves the image the founder meant to replace. The fake and the real store disagree, so the tests cannot catch either case.
Fix: a re-upload of a side replaces that side inside the unsent version (delete the old stored file); `sendDesign` picks the highest unsent version and requires both sides in that version; add a test, and make the fake order rows like the database.

**CO-M5. "Payments configured" is easy to get wrong, and when it is true Phase 1a dead-ends.** (Sweep part confirmed by probe.)
`src/lib/custom-orders/runtime.ts:103-106`, `src/lib/custom-orders/workflow.ts:262,343,763-787`, admin request page.
- "Present" means any non-empty `STRIPE_SECRET_KEY` that does not contain the word `placeholder`. The value in `.env.example`, `sk_test_replace_me`, counts as configured.
- With any key present and the deposit switch on (the default), customers cannot accept a first quote or ask for a change; they see "Payment is being set up; we will email you." This is fail-closed and matches the founder's rule, but there is nothing they can do, and "Close expired" then expires them at day 14 (probe: `closed: 1`, status `EXPIRED`).
- With no key, deposits are effectively off: a customer accepts the quote and design starts unpaid. The settings page says this clearly in both states. The **request page and the queue say nothing**, so the founder working a request cannot see which regime applies.
Fix: treat only keys of a real shape as configured (`sk_live_`/`sk_test_` plus length, not `replace_me`); show the deposit state on each request page and above the queue; do not expire a request while deposits are active but cannot be paid.

**CO-M6. Customer-facing text that the code does not carry out.**
- `src/app/custom/request/page.tsx:98-100`: the form shows the five deposit sentences and the "including the deposit rule above" tick box whenever the switch is on, even when deposits are inactive and no deposit will be asked.
- `src/lib/custom-orders/status.ts:198-203`: at `AWAITING_DEPOSIT` the customer's page headline is "Design starts once the deposit is paid" beside an "Accept quote" button and no deposit. `:222-227`: after approval it says "Pay the balance to start production" and there is no way to pay in this phase.
- `src/lib/custom-orders/deposit.ts:110`: "Each change ... also counts toward the final price." Founder answer 7, and `changeDepositDecision`, say later change deposits are charged on top once the balance would fall under 10%.
- `src/app/r/[token]/result-codes.ts:15`: the refusal says "up to 2,000 characters"; the server limit for a change comment is 1,000 (`CHANGE_COMMENT_MAX`).
- `deposit.ts:109`: "If Thi Bút cannot deliver your design, the deposit is returned." No refund code exists yet (Phase 1b). It is a promise the founder must keep by hand until then.
- Accurate as built: "inspiration only, not an exact copy" (references are shown only to the admin with that label), "photos used for this order only, not for marketing" (no code path publishes them), "nothing is charged before you agree to the quote". The form makes no retention promise, which is right: deletion is manual.
Fix: choose headlines and form sentences from `depositsActive`, not from the switch; reword the change sentence to match answer 7; in 1a replace "Pay the balance" with "We will email you about payment".

**CO-M7. Upload size is checked from a header the client controls, then the whole body is buffered.**
`src/app/api/custom-requests/uploads/route.ts:51-64`, `src/app/api/admin/custom-orders/[id]/proofs/route.ts:51-68`.
A missing or false `Content-Length` passes the check and `request.formData()` reads the entire body into memory before `file.size` is looked at. On Vercel the platform refuses bodies over 4.5 MB first, so the exposure there is small (and an over-size admin proof gets the platform's bare error page, not the friendly message). On any other host the public route is an unauthenticated memory exhaustion.
Fix: refuse a request without a valid `Content-Length`; read `request.body` through a counting reader that aborts past the limit before parsing.

### Low

**CO-L1. Decoding headroom.** `src/lib/services/UploadService.ts:8,131-133,169`. The shared service allows 8192 x 8192 pixels (67 megapixels, about 270 MB decoded) and re-encodes PNG at level 9. A 4 MB flat-colour PNG at that size is cheap to make; 30 per 10 minutes per address, several at once. Pass a lower pixel limit (for example 40 MP) and a 4 MB output cap for this path. Magic-byte sniff, format cross-check with sharp's own reading, re-encoding, EXIF removal, server-chosen random names and `access: "private"` are all in place; SVG, GIF, PDF, HEIC and a JPEG-prefixed SVG are refused.

**CO-L2. Customer writes are bound to the status, not to the token or the quote state.** `workflow.ts:296-313`, `workflow-store.ts:611-636`. If the admin sends a revised quote (status unchanged, link rotated) or reissues the link in the few milliseconds between a customer action's read and its write, an approval made with the old link still lands, and can land with a revised quote pending. Add `linkTokenHash` to the `where` of customer writes, and for approval require "no SENT quote newer than the accepted one" inside the transaction.

**CO-L3. Email address abuse on the form.** `src/lib/custom-orders/submit-request.ts:126-131`. Three junk requests under a victim's address block the victim's own request, send them three emails whose greeting carries attacker-chosen text (escaped, up to 120 characters), and the refusal sentence confirms that an address has open requests. Bounded by the submit limits. Use a neutral refusal, and consider counting only requests the address has opened by link.

**CO-L4. Email links depend on `NEXT_PUBLIC_APP_URL`.** `src/lib/custom-orders/emails.ts:23-25`. Unset, the emailed link is `http://localhost:3000/r/...`; the send still counts as delivered, so the link is never shown on screen either. The on-screen link uses the request host instead. Use one source and refuse to send in production without it.

**CO-L5. Retention details.** `workflow.ts:823-888`, `:547-555`.
- Retention (and "Delete this request's files now" on a delivered request) deletes the stored image of the approved proof. The row with its SHA-256, version and approval time stays, the picture does not. Decide whether the approved image should be kept as the approval record.
- Batches are ordered oldest first; an item the store keeps refusing stays at the head and can starve newer ones.
- Stored objects with no row are possible and invisible to clean-up: an upload stored when `recordPendingUpload` fails, a proof stored when `addProof` fails, and `discardProof`, which deletes the row and ignores a failed file delete.
- Boundaries are correct: only `CANCELLED`/`DECLINED`/`EXPIRED` after 30 days and `DELIVERED` after 365, re-checked by the rule and not only the query; open requests are never touched; orphans only after 24 hours and only when unclaimed; "Close expired" acts only on `AWAITING_DEPOSIT` at or after the configured day.

**CO-L6. The admin's "shown once" link.** `custom-orders/actions.ts:62-81`, `[id]/page.tsx:91-97`. The cookie holds the sealed token and request number, is `HttpOnly`, `SameSite=Strict`, `Secure` in production, scoped to that request's admin path, and expires in 5 minutes. It is shown on every reload within those 5 minutes, not once, and it is sealed with the same key and format as the customer's receipt cookie (no privilege crosses, but a separate key is cleaner). Separately, `AdminNotice` prints any `?notice=`/`?error=` text from the address (escaped): a crafted link can show the signed-in admin a false sentence.

**CO-L7. Token lookups before the limiter in customer actions.** `src/app/r/[token]/actions.ts:33-39,69-71`. `validToken` queries the database before `limited` runs, so the action endpoints give unlimited lookups. Guessing a 256-bit token is not feasible; this is load only. Limit first.

**CO-L8. Placeholder secrets are accepted.** `runtime.ts:35-41`. The `.env.example` value for `ANON_SESSION_SECRET` is longer than 32 characters and would be used to seal tickets and receipts. With a known secret, tickets can be forged for any `*.blob.vercel-storage.com` address. Refuse values containing `replace`.

**CO-L9. Admin-only loose ends.** `saveQuote` and `addProofImage` check the status, then write without repeating it in the write; `updateBrief` can change sides or size after a quote is accepted without touching the quote (the notice asks the admin to save the quote again). No illegal status move is reachable from the admin forms: `adminMove` allows only decline (from new), cancel (before paid) and reopen (from approved), each through `canTransition` and a conditional write.

## 5. Admin guard table

Every entry calls the guard as its first statement. A source test (`custom-orders-workflow-schema.test.ts:81`) pins this.

| Path | Kind | Guard |
| --- | --- | --- |
| `/adm/admin/custom-orders` | Page | `requireAdmin()` |
| `/adm/admin/custom-orders/[id]` | Page | `requireAdmin()`, then UUID check |
| `/adm/admin/custom-orders/settings` | Page | `requireAdmin()` |
| `saveQuoteAction`, `sendQuoteAction`, `withdrawQuoteAction` | Server actions | `requireAdmin()` |
| `sendDesignAction`, `discardProofAction`, `newLinkAction` | Server actions | `requireAdmin()` |
| `updateBriefAction`, `saveNotesAction`, `moveRequestAction` | Server actions | `requireAdmin()` |
| `deleteRequestFilesAction`, `closeExpiredAction`, `deleteExpiredFilesAction`, `saveSettingsAction` | Server actions | `requireAdmin()` |
| `GET /api/admin/custom-orders/[id]/files/[fileId]` | Route | `assertAdminApi()`; 404 for signed-out; file must belong to the request in the path; type from stored metadata limited to PNG/WebP/JPEG; file name built from the request number; `private, no-store`, `nosniff` |
| `POST /api/admin/custom-orders/[id]/proofs` | Route | `assertAdminApi()`; same-origin check; size, sniff and re-encode as customer uploads (see CO-M7) |

Server actions also get Next.js's own Origin/Host comparison (data-security guide). The Design and Prepare Films links carry only the request id, and neither tool reads it yet.

## 6. Customer actions and their server-side checks

| Action | Token re-validated | Rule check | Write | Cannot |
| --- | --- | --- | --- | --- |
| Accept quote (first) | `resolveCustomerRequest` in the action and again in the use case | Status `AWAITING_DEPOSIT`; refused when deposits are active; `canTransition` | One transaction: request `WHERE id AND status`, quote `WHERE id AND requestId AND status = SENT` | Accept a withdrawn or replaced quote; win twice from two tabs (tested) |
| Accept revised quote | Same | An accepted quote exists; status in design, design sent or change pending | Same transaction shape, status unchanged | Accept a superseded version |
| Approve design | Same | Status `DESIGN_READY`; no revised quote pending; a sent proof exists | Request `WHERE id AND status`; records proof id, time, email | Approve an older version (each send rotates the link and only the newest sent version is taken); see CO-L2 and CO-M4 |
| Request a change | Same | Status `DESIGN_READY`; comment 1 to 1,000 characters after normalising; refused when deposits are active | Same; change row created in the transaction | Send unbounded or empty text |
| View proof image | Token from the path, each request | Proof belongs to the request, was sent, not deleted | None | Read another request's or an unsent proof |

All ids come from the token's own request; the forms carry only the token (and the comment). Customer text is rendered through React escaping; there is no `dangerouslySetInnerHTML` in the new code. Displayed deposit and balance amounts are computed on the server from stored quotes and settings; no amount is read from the browser.

## 7. Confirmed sound

- **Token**: 32 random bytes, base64url, 43 characters, strict pattern; only the SHA-256 hash stored, in a unique index, looked up by equality, then compared in constant time; expiry 30 days after closing; rotated on Send quote, Send design, new link and reminder; wrong, malformed, expired and rate-limited all give the same not-found.
- **Headers**: `/r/:path*` in `next.config.ts` is listed after the general rule, and the Next docs say the last matching key wins: `Referrer-Policy: no-referrer`, `Cache-Control: private, no-store`, `X-Robots-Tag: noindex, nofollow`. The page also sets `robots` and `referrer` metadata and is `force-dynamic`; the file route sets the headers itself. No analytics or third-party script is loaded by the layout, and header and footer have no external links. CSP is unchanged in the diff; nothing was loosened.
- **Tickets**: AES-256-GCM, key derived for tickets only; a ticket opens only for its purpose, its session, within two hours; a session cannot pass as a ticket or the reverse; the receipt key is separate. One ticket cannot attach to two requests (`DesignRequestFile.objectKey` unique, claimed in the same transaction).
- **Form**: strict schema refuses unknown keys (`status`, `tier` and ids cannot be assigned); sizes, reference designs (published, public, with images) and reference counts are decided from the database; text is NFC-normalised, stripped of hidden characters and length-capped; emails with line breaks, commas or display names are refused; honeypot answers as success and stores nothing; logs carry only error class names.
- **Money**: BigInt minor units throughout; totals computed on the server; one base line; a discount cannot bring the total to zero or below; over $100,000 refused; sent versions are never rewritten; the double-sided line comes from `resolveSideSurchargeMinor`. No file under checkout, pricing, ledger, webhooks, `money.ts` or existing actions is in the diff.
- **Migration 0005**: matches `schema.prisma` column for column by reading and by the repo's schema test; one enum and eleven tables, foreign keys only towards existing tables, no existing table altered; safe after 0000 to 0004.
- **"Custom keepsake" at price 0**: cannot be bought. The catalog cart needs a design linked to the product (none), and every price path (`calculateItemQuote`, the gallery quote through `resolveVariantPricing`) refuses a variant whose price is zero. It is also seeded as `DRAFT` in production.
- **Emails**: the customer's email holds the link, a fixed text, the greeting name (escaped) and the request number; the founder's holds the request number only. Subjects are fixed. Without Resend nothing is sent, the skip is logged with the request number only, and the link is shown on screen instead.
- **Tests**: `tests/admin-sidebar.test.ts` was extended, not weakened. Not covered: the real database store (`workflow-store.ts` conditional writes are only read, never run), the route handlers beyond source patterns, limiter behaviour, and the cases in CO-M3, CO-M4 and CO-M5.

## 8. Could not be verified here

Migrations against Postgres; the real store's transactions under concurrency; real Blob reads, writes and deletes (the raw authenticated fetch matches what `@vercel/blob`'s own `get` does, by reading); sharp behaviour on hostile images (no Linux binary); real emails; response headers as served by a running Next.js or by Vercel; the platform's 4.5 MB refusal; whether Upstash, `NEXT_PUBLIC_APP_URL` and a Stripe key are set on the deployment; whether Prisma's unique-violation `meta.target` names `objectKey` on this version (if not, a reused ticket gives the generic "could not save" message, still refused).

## 9. Hand-test list for the founder (preview deployment)

1. Submit a request with two phone photos and one reference image. Check the confirmation, the email, and that the request page in the admin shows them. Try a HEIC photo and a PDF: both refused with a clear sentence.
2. Open the private link in a private window. Change one character: you must get the ordinary not-found page.
3. On the Settings page, read the two lines about payments and email. Confirm they match what you expect. Then open a request: note that it does not say whether a deposit applies (CO-M5).
4. Save and send a quote. Confirm the old link is dead and the new one works. Accept the quote as the customer.
5. Double-sided request: upload front, back, then a new front, and press Send design. Look at what the customer sees (CO-M4).
6. As the customer, ask for a change, then approve the second version. Reopen from the admin and confirm the approval is cleared.
7. Send a revised quote while the design is with the customer: approval must be refused until the new price is accepted.
8. Read every sentence on the form and on the customer's page about deposits and payment against what actually happened in steps 1 to 7 (CO-M6).
9. Sign out of the admin and open a photo address copied from the request page: it must answer "Not found".
10. Cancel a test request, then use "Delete this request's files now"; confirm the photos show as deleted and the quote and log remain.
11. Press "Delete expired files" a day after an abandoned upload and check the count.
12. With email set up, check the link in each email opens the live site, not `localhost` (CO-L4).

## Resolution (2026-11-26)

| Finding | Action |
| --- | --- |
| CO-H1 | Fixed. Site-wide daily caps on uploaded images and bytes counted in the database, per-address and per-visit limits, automatic removal of abandoned uploads, manual button raised to 200 with a remaining count |
| CO-H2 | Fixed. Caps count only requests that were created. Past the daily number, requests are held for review; an emergency ceiling shows "please email us" |
| CO-M1 to CO-M7 | Fixed. CO-M3 keeps one gap: if the email is accepted and the link write then fails, the emailed link is dead, the old one still works and the admin sees a failure |
| CO-L1 to CO-L9 | Fixed. CO-L6 uses a server-signed notice in place of a code list |

Customer-facing sentences are in `src/lib/custom-orders/customer-text.ts` for the founder and counsel to review. The refund sentence describes a manual process in this phase.

After the fixes: type check clean for `src` and `tests`; 292 tests pass; eight older suites cannot load in the review environment. Not verified: the migration and every query on Postgres, real storage, email, a browser and a build. The fixes have not had a second independent review.
