# Personalized templates (Phase 2): security-first review (PT-R1)

Date: 2026-11-29. Reviewer: independent, read-only. Branch `feat/personalized-templates`, commit `b414611` over base `7b0d189` (44 files, 5,479 added lines).

## 1. Scope

Everything in `git diff 7b0d189 b414611`: the template rules, store and use cases in `src/lib/custom-orders/`, the admin template page, actions and three routes, the design page and cart change, the Personalized form, action and confirmation page, the photo swap on the private link, migration `0010_design_templates`, and the tests. Read alongside `docs/CUSTOM_ORDER_PLAN.md` (the "As built: Phase 2" section), `docs/CUSTOM_ORDER_REVIEW_1A.md`, `AGENTS.md` and the Next.js 16.3.0 docs in `node_modules/next/dist/docs/` (route segment config, server actions, data security, `serverActions.bodySizeLimit`).

No code was changed. No database, network, dev server, build or install was used. `.env*` files were not read. The only file written is this one.

## 2. What was run

| Check | Result |
| --- | --- |
| Type check, `.next` excluded (temp tsconfig in `/tmp`) | Clean for `src/` and `tests/`. (My temp config also pulled in `scripts/`, which the project's own tsconfig excludes; the 7 errors there are old scratch scripts and are not part of this change.) |
| `node --import ./scripts/test-loader.mjs --test 'tests/**/*.test.ts'` | 422 tests: 413 pass, 9 fail. **No assertion failure.** All 9 are environmental (table below). Both `personalized-templates*.test.ts` files pass in full, as do the five `custom-orders*.test.ts` files. |
| ESLint on the 41 changed `.ts`/`.tsx` files | Clean, exit 0 |
| Probe 1 (pure modules, `/tmp/probe/probe.ts`) | Template validator, price and swap arithmetic, form parser with hostile input: behaved as intended (section 8) |
| Probe 2 (use cases on the repo's in-memory fakes) | Confirmed PT-H1, PT-M3 and PT-M5 below |

Failures, each read individually:

| File | Cause |
| --- | --- |
| `calligraphy-ai-inngest`, `checkout-cart-studio`, `print-master-fonts`, `security-auth` | `Could not load the "sharp" module using the linux-x64 runtime` (file fails to load; 0 tests ran) |
| `keepsake-admin-input` (5 of 6 pass), `next-tracks-features` (3 of 4), `studio-ux-redesign` (6 of 7) | `PrismaClientInitializationError: could not locate the Query Engine for runtime "debian-openssl-3.0.x"` raised after the tests ended |
| `wysiwyg-regression` | `Cannot find module '@resvg/resvg-js-linux-x64-gnu'` |
| `qa-audit-verification`: "QA End-to-End Contract: Quote -> Checkout ... -> Refund 403 Revocation" | The same missing resvg binary. This is the end-to-end test the developer did not re-check. It could not run here either, so **it is still unverified** on a machine with the right binaries. |

These are the same eight files and the same QA test that failed for the same reasons in review 1A. Consequence worth knowing: `checkout-cart-studio` did not load, so the cart's runtime behaviour (including the new refusal) was checked here only by reading and by the source-level test.

## 3. Explicit statements

**(a) Is any private file reachable without the admin session or the right token?** I found no path. Template layers are written with the same private store as customer photos, in the fixed folder `design-template-layers`, and are read only by `GET /api/admin/design-templates/[designId]/files/[assetId]`, which needs the admin session, looks the asset up inside that design's own template, and answers 404 otherwise. The project file is served only by the admin `.../project` route. Customer photos (original and replacement) are served only by the existing admin file route. The customer's link still serves only sent proofs of its own request (`src/app/r/[token]/files/` holds `[proofId]` only). No page or client component receives a storage address. The public `TemplateOffer` carries no scene, asset or note.

**(b) Can a customer alter the price, or get a Personalized order on a non-template design?** No. The form has no price, tier, status, template or deposit field, and the parser is a strict object, so extra keys are refused (probe). The design comes from the slug, the template from the design, the price from the chosen variant as read at submit time, and the variant must be one of that template's own sizes; a variant id from another template or product answers "That size is no longer available". A slug with no active, complete template on a published design answers "not available" before any cap is counted. Tier and status are constants in the server code. The price is stored as quote version 1 and the admin's quote actions refuse a Personalized request, so it cannot be revised afterwards either.

**(c) Can a link holder or an anonymous visitor cause unbounded storage or work?**
- Storage: no new avenue. Replacement photos go through the existing public upload route and its existing caps (per address, per session, site-wide per day). The link adds nothing an anonymous visitor does not already have. But the swap's upload session is **not** bound to the request or the token as the plan says (PT-M4).
- Work: **yes, in one respect.** While deposits are not active (the only regime in which a request can progress today) the number of photo swaps per order has no limit (PT-M3). Each swap needs the founder to have sent a preview first, so the founder can stop the loop by not answering, but nothing in the code stops it.
- Anonymous requests are capped as for the custom form (3 per address per hour, 3 per email per day, hold, emergency stop), counted over both tiers. The hold, however, can be undone by the unpaid sweep (PT-H1).

No Blocker was found. PT-H1 should be fixed before a template is switched on in production.

## 4. Findings

### Blocker

None.

### High

**PT-H1. The unpaid sweep emails a working link to a request that is held for review, and expires held requests unseen.** (Confirmed by probe on the fakes; real store by reading.)
`src/lib/custom-orders/submit-personalized.ts:164,184` (a held request is created at `AWAITING_DEPOSIT` with its price `SENT`), `src/lib/custom-orders/workflow.ts:1055-1104` (`runUnpaidSweep`), `src/lib/custom-orders/workflow-store.ts:1030-1058` (`listAwaitingDeposit`, `markReminderSent`: neither looks at `heldAt`).
- In the custom flow a held request sits at `SUBMITTED` and `sendQuote` refuses it, so "held" and "awaiting deposit" never met. A held Personalized request is born in `AWAITING_DEPOSIT`, with `waitingSince` equal to its creation time.
- Probe: a held Personalized request, 8 days old, "Close expired" pressed: `reminded: 1`. The reminder carries a fresh link; that link opens the request, "Accept and Start My Preview" succeeds, and the request is `IN_DESIGN` while still marked held. At 15 days the same button closes it as `EXPIRED` although nobody ever looked at it and the customer was never sent a link.
- Scenario: the hold exists for the day somebody floods the form with other people's addresses. Every one of those held requests gets "Your quote is still waiting" with a live link a week later, the first time the founder presses the button.
- Fix: skip rows with `heldAt` set in `listAwaitingDeposit` (and repeat `heldAt: null` in the `where` of `markReminderSent` and of the expiry move); start the unpaid clock at release, not at creation; refuse `acceptQuote` while `heldAt` is set. Add a test, and make the fake filter like the database.

### Medium

**PT-M1. When an active template stops being complete, the design silently goes back to Buy Now.**
`src/lib/custom-orders/templates.ts:267-268`, `src/lib/custom-orders/template-offer.ts:29,43`, `src/lib/custom-orders/template-rules.ts:182-185`, `src/app/actions/cart.ts:437,711`.
- The offer is "all or nothing": if any one chosen size is deactivated, has its price set to 0 or its dimensions cleared (or its product is deactivated), `templateOfferForDesign` returns null. The design page then shows the ordinary purchase panel for every size that is still on sale, and the cart accepts it, although `DesignTemplate.active` is still true. The repo's own test shows the null (`personalized-templates.test.ts:330-331`).
- The same happens on any error while reading the template (both `catch` blocks answer "no template"), not only when migration 0010 is missing: a transient database error on that one query turns a photo design into an ordinary product for that request.
- Nobody is told. The admin page keeps the badge "Template on" and the sentence "Buy Now is not offered, and the server refuses it" (`templates/[designId]/page.tsx:88`), which is then untrue; the list of problems is visible only if the founder opens that page.
- Scenario: the founder sets the Large size's price to 0 while repricing. The design made for a customer's photo can now be bought as shown in Small and Medium.
- Fix: decide "not for sale as it is" from `template.active` alone. Active and complete: Personalize. Active but incomplete, or unreadable for a reason other than "table missing": no Buy Now, Custom Design only, and the cart refuses. Drop only the broken size from the offer instead of the whole offer. Show "on, but not offered: ..." on the admin page and in the Designs list.

**PT-M2. Buy Now is refused at add-to-cart only; checkout itself never asks.**
`src/app/actions/cart.ts:437,711` (the only two checks), `src/lib/services/CheckoutService.ts` (unchanged: confirmed, no file under checkout, pricing, ledger or webhook is in the diff).
- A cart line added before the template was switched on can be paid for (the developer's note), and its quantity can still be raised. I think this is acceptable for a first launch only if the founder is told: the customer receives the design as shown, at the catalog price, with no photo. It is a wrong product rather than a money or data problem.
- A second entry point is not covered at all: `POST /api/checkout` in its direct form takes a personalization session, and the design comes from `resolvedSession.designId` (`CheckoutService.ts:1285`). `/api/personalization/analyze` accepts a `designId` from the caller (`analyzeService.ts:37,104`), subject to that design's creator policy. Both routes are live although the Studio pages are redirected. I confirmed the code path by reading; whether a catalog design's stored policy lets it through needs the database, so the end result is **not verified**.
- `POST /api/checkout/gallery` sells gallery items, not designs, and is not affected.
- Fix without touching money code: one read-only guard at the top of cart checkout and direct checkout ("this design is now made with your photo", using `BUY_NOW_REFUSED_FOR_TEMPLATE`), before any quote is built; the cart page marks such a line; the template page shows how many open carts hold the design before switching on.

**PT-M3. Photo swaps are unlimited while deposits are not active.** (Confirmed by probe: 13 swaps on one order, 39 replacement photos, `freeSwapsUsed` stays 1.)
`src/lib/custom-orders/workflow.ts:472-481`, `src/lib/custom-orders/status.ts:128-134`.
After the free swap, "further swaps go ahead uncharged" has no ceiling. Each swap needs a preview the founder sent, so the cost is founder work (one new preview per swap) plus up to three stored photos per round; replaced photos are kept until the request's retention date. With deposits active the further swap is correctly refused with the payment sentence.
Fix: a hard limit on uncharged swaps per order while deposits are inactive (for example the free ones plus two), then "please write to us"; show the count on the admin page (it shows only the free count today).

**PT-M4. The replacement upload is not bound to the request or the link, although the plan and a test title say so.** (Confirmed by probe.)
`src/app/r/[token]/page.tsx:119`, `src/lib/custom-orders/workflow.ts:487-492`, `src/lib/custom-orders/runtime.ts` (`issueUploadSession`), test "the replacement upload is bound to the link token, the page's session and the request" (`tests/personalized-templates.test.ts:808`).
The session the private page issues is the same anonymous session the public forms issue: a random id and an expiry, nothing about the request. A swap is accepted with any valid session and tickets from it, for example one taken from `/custom/request`. What the code does enforce: the token is re-validated, the tickets must be sealed by this server, unexpired, of purpose PHOTO, all from one session, and not already on any request (unique `objectKey`). So this is not a way to read or steal anything, and uploads stay under the public caps. But there is no per-request or per-link upload cap, and the "only when a swap can be sent" rule on the page is not a control, because sessions are free elsewhere.
Fix: seal the request id (and a hash of the link token) into the session issued on the private page, check both in `requestPhotoSwap`, and refuse such a session on the public forms; or correct the plan and the test title.

**PT-M5. Customer sentences that the code does not carry out.**
- `customer-text.ts:176-184`, shown at `r/[token]/page.tsx:276`: "Each further photo costs 10% of the fixed price: $9.90, paid before we redo the preview" is shown whenever a swap is possible, including while deposits are inactive, when a further swap is in fact not charged. The contradiction is corrected on the page only after the free swap is used (`PHOTO_SWAP_NOT_CHARGED_NOW`). Probe: page model `{ freeLeft: 0, canSend: true, notChargedNow: true }`.
- `customer-text.ts:224,235`: the confirmation page and the first email say "Open your private page to confirm the price". With deposits active the customer cannot confirm anything: the page says "Payment is being set up; we will email you", and the sweep leaves the request waiting on us. A template switched on in that regime takes photos from customers who then cannot move.
- `personalizedDepositSentences`: "counts toward your final price", "is kept", and the refund line. As in CO-M6, no payment or refund code exists; these are promises the founder keeps by hand.
- The number of free swaps and the percentage shown are today's settings, not the ones the customer agreed to (`workflow.ts:250-255`). The submit event stores `depositPercent` and `depositMinor`, but nothing reads them back; lowering "free photo swaps" removes a swap the customer was promised.
- `emails.ts:91`: the reminder for a Personalized request speaks of a "quote" (the developer's note).
- Accurate as built: "one free photo swap" (default setting 1, counted atomically), "the wording and layout are fixed and cannot be edited" (no text field exists and the admin's brief and quote edits are refused), "stored privately, used only to make this piece", "nothing is made before you approve".
- Not all in one file: about twenty customer-facing sentences are still literals elsewhere, for example the photo and "could not save" refusals in `submit-personalized.ts:107-123,203,228`, the field messages in `personalize-form.ts`, and the headings of the two new pages. None is a promise about money, which is what the source test checks.
Fix: choose the swap sentence from `depositsActive`; do not offer Personalize (or say "we will email you") while deposits are active and unpayable; read the percentage and free-swap count from the request's own snapshot.

### Low

**PT-L1. Offered sizes are not re-checked against the design's products.** `template-store.ts:190-197`. `saveTemplate` only accepts sizes of products the design is offered on, but afterwards the template reads its variants by id alone. If the design is taken off a product, the template still sells that product's sizes.

**PT-L2. Guard is not the very first statement in the three template routes.** `layers/route.ts:44`, `project/route.ts:18`, `files/[assetId]/route.ts:21`: `await params` runs before `assertAdminApi()`. Harmless (nothing is read or validated before the guard) and the source test allows it, but it differs from the 1A routes.

**PT-L3. Migration 0010 and a dangling `templateId`.** `migration.sql:80`. The foreign key is added without checking existing rows. No code before this commit ever wrote `DesignRequest.templateId` (checked at `7b0d189`), so it should be null everywhere; a hand-made non-null value would make the migration fail and leave it recorded as failed. Run `SELECT count(*) FROM "DesignRequest" WHERE "templateId" IS NOT NULL` before deploying. The foreign keys also mean a design with a template, and a size used by a template, can no longer be deleted (`RESTRICT`); no code deletes either today.

**PT-L4. The project file form is a server action with the default 1 MB body limit.** `templates/actions.ts:45`. The 800 KB check is unreachable for a larger file: Next.js refuses the body first with its own error page. Real project files are far smaller (the parser's limit is 200,000 characters).

**PT-L5. Admin messages for a wrong project.** `template-rules.ts:49-50`. The editor's parser already refuses more than one photo slot, so "found 2" can never be shown; the admin sees only "This is not a valid keepsake project file". "found 0" works.

**PT-L6. Layer names.** `template-rules.ts:87`. `.` and `..` pass `isSafeLayerFileName` (and the editor's schema). The name is only a database value and is cleaned for the download header, so nothing is reachable; refuse them anyway. Two uploads of the same new name at once end in an unhandled unique-constraint error (the stored file is cleaned up).

**PT-L7. The request page shows the template as it is today.** `custom-orders/[id]/page.tsx:117-118`. If the founder edits a template's project or layers while a request is open, the "Prepare preview" links give the new files, not the ones the customer ordered from.

**PT-L8. A Personalized request can only be cancelled, never declined.** It is born past the "declined" stage, and the refusal reads "can be declined only before a quote is sent". A spam request held for review has to be cancelled with a reason.

**PT-L9. `/design/<anything>/personalize/received` renders "Photo Received" for any slug**, including one that does not exist (it reads only the cookie). No data is shown without the sealed cookie.

**PT-L10. A template can be saved as double-sided** although the schema comment says version 1 is single-sided. The price and the two-sided proof rule follow correctly; the form does not tell the customer the piece has two sides.

## 5. Admin guard table

| Path | Kind | Guard | Notes |
| --- | --- | --- | --- |
| `/adm/admin/catalog/templates/[designId]` | Page | `requireAdmin()` first | then UUID check, `notFound()` |
| `saveTemplateAction` | Server action | `requireAdmin()` first | UUID check; project size; all rules in `saveTemplate` |
| `activateTemplateAction` | Server action | `requireAdmin()` first | every activation rule re-read on the server |
| `deactivateTemplateAction` | Server action | `requireAdmin()` first | |
| `removeTemplateLayerAction` | Server action | `requireAdmin()` first | asset must belong to that design's template; switches off if now incomplete |
| `POST /api/admin/design-templates/[designId]/layers` | Route | `assertAdminApi()` (after `await params`); 404 when signed out | same-origin required (no `Origin` is refused); body counted while read, 4 MB; magic bytes; sharp decode and re-encode; private store; at most 6 files; name checked |
| `GET .../files/[assetId]` | Route | `assertAdminApi()` (after `await params`); 404 | asset looked up inside that design's template; type limited to PNG/WebP/JPEG; `private, no-store`, `nosniff`; cleaned file name |
| `GET .../project` | Route | `assertAdminApi()` (after `await params`); 404 | re-checked scene, written by the editor's serializer; `private, no-store`, attachment |
| `/adm/admin/custom-orders`, `/adm/admin/custom-orders/[id]` | Pages (changed) | `requireAdmin()` still first | tier filter limited to the two known values |

The storefront pages, the Personalized action and the swap action are public by design. The swap action checks the token's shape, then the limiter (shared bucket, 20 an hour per address), then the database, then repeats status, link, latest preview and free-swap count inside one conditional write. It lives in `swap-actions.ts`, outside the older test that scans `actions.ts`, but the new source test covers it on its own terms (single export, order of checks, the only three form fields read, no logging), so it is not left unguarded.

## 6. Activation rules, and what happens when things change later

Enforced on the server at "switch on" (`activateTemplate`): design published and public with an image; exactly one photo slot; every layer the project names uploaded; at least one size; every size active, on an active in-house product, with dimensions and a price above zero; a usable multiplier for double-sided. The storefront re-applies all of them on every read.

| Later change | Design page | Personalize form and submit |
| --- | --- | --- |
| Design unpublished or made private | 404 | 404; submit "not available" |
| Category or collection hidden | Page stays open (existing rule), Personalize still offered | Works |
| A size deactivated, priced 0, dimensions cleared, product deactivated | **Buy Now returns** for the sizes still on sale (PT-M1) | 404; submit "not available" |
| Layer removed, sizes edited, new project saved | Template switches itself off and says so | 404 |
| Design taken off the product | Personalize still offered in that product's sizes (PT-L1) | Works |
| Migration 0010 not applied | Buy Now as before; one log line a minute; page and cart do not throw (both reads are caught) | 404 |

## 7. The reused quote machinery

- Admin `saveQuote`, `sendQuote`, `withdrawQuote` and `updateBrief` refuse a Personalized request; the page hides those forms. Cancel works and supersedes the stored price.
- Customer "accept": the same action as a first quote. Refused while deposits are active; otherwise moves to `IN_DESIGN` under the status and link conditions. There is never a revised price, so the "accept revised quote" branch is not reachable for this tier.
- A free-text change request is refused for this tier; the only change is the swap.
- Totals: one BASE line, integer cents, through `computeQuote`. Double-sided: base times multiplier, rounded half up (9,901 at 15,000 bps gives 14,852).
- Unpaid sweep: reminder at day 7 and close at day 14 from the request's creation; correct for a normal request, wrong for a held one (PT-H1); wording speaks of a "quote".

## 8. Probe results (hostile input)

- Project file: two photo slots, zero slots, a slot hidden under an unknown key or nested inside a block, `__proto__` / `constructor` keys at any depth, `1e308`, `1e999`, `"true"` as a string, duplicate ids, a path in a layer name, 100,000 nested brackets (11 ms), 200,001 characters, a non-string: all refused with a fixed sentence that repeats nothing from the file.
- Price: zero, negative, a non-bigint, an unknown `sides`, a multiplier outside 10,000 to 30,000: null (not offered).
- Free-swap test: negative, fractional, NaN, string and infinite counts: not free.
- Form: `priceMinor`, `tier`, `status`, `templateId`, `variantId` as extra keys, a prototype-keyed object, arrays and objects in place of strings, path and upper-case slugs, four tickets, a 2,001-character ticket, control characters in the name, a header break in the email, a 1 MB note, `true` for a tick box: all refused.

## 9. What could not be verified

- Anything against PostgreSQL: migration 0010 on real rows, the hand-typed queries at run time, the unique-constraint path for a reused photo, behaviour of the storefront with 0010 missing (read only).
- Private storage, sharp (layer and photo re-encoding, pixel limits) and resvg: no Linux binaries here.
- The QA end-to-end test and the cart and auth suites (did not load).
- The pages in a browser; Next.js behaviour of the layer upload redirect behind the production proxy; the 1 MB action limit in practice.
- Whether a catalog design's stored policy lets the direct checkout path through (PT-M2).
- Email delivery and the wording as rendered.
- The deployment's rate-limit store (CO-M1 still applies to every limit here).

## 10. Hand-test list for the founder

1. Before deploying: run the `templateId` count in PT-L3; it must be 0. Apply 0010, then deploy.
2. Signed out, open `/api/admin/design-templates/<design id>/project` and a layer link copied from the admin page: both must be "Not found".
3. Make a template end to end. Try to switch it on with a layer missing, with the design unpublished, and with a size priced 0: each must be refused with the reason.
4. Template on: the design page shows the two buttons and no Buy Now. In a second browser that had the page open before, press its old Buy Now: it must be refused with the "made with your photo" sentence.
5. Put the design in a cart, then switch the template on, then try to pay. Decide whether what happens is acceptable (PT-M2).
6. With the template on, deactivate one of its sizes under Catalog. Look at the design page: today Buy Now comes back (PT-M1). Reactivate it.
7. Send the Personalized form with one photo. Check the email, the private page ("Fixed Price", the right amount for the size), accept, upload a preview, send it.
8. On the private page use "Use a Different Photo" twice in a row (send a new preview in between). Read the sentences each time and check they match what happened (PT-M5). Open the page in two tabs and send a swap from both: only one may win.
9. On the request page, check the old photo is marked "Replaced by the customer" and both "Prepare preview" downloads work.
10. Lower the "hold for review" number on the settings page until the next request is held, send a Personalized request, confirm no link is emailed. Then check with the developer that "Close expired" does not write to it (PT-H1) before using that button.
11. Change the size's catalog price after a request exists: the request's price must not change.
12. Open `/design/<slug>/personalize` for a design with no template: "not found".

## Resolution (2026-11-29)

| Finding | Action |
| --- | --- |
| PT-H1 | Fixed for both tiers. A held request gets no reminder or email, cannot be acted on through its link, does not expire, and its clock starts at release |
| PT-M1 | Fixed. Unsellable sizes are dropped; with none left the page shows "being updated" with Custom Design only; admin shows a warning. Buy Now returns only when the template is switched off. If the template tables are missing, designs keep Buy Now |
| PT-M2 | Fixed with a validation at checkout start for cart and personalization-session checkout. No price, ledger, earnings or signature code changed (diff read by the CTO: additions only) |
| PT-M3 | Fixed. `maxPhotoSwapsPerOrder`, default 3 including the free one; the admin can allow one more |
| PT-M4, PT-M5 | Fixed. Terms are snapshotted on the request at submit |
| PT-L1, L2, L3, L6 | Fixed. L4, L5 documented. L7 to L10 left as cosmetic |

Migration 0010 was edited in place (never applied). After the fixes: type check clean for `src` and `tests`; 429 tests pass; eight older suites, including the cart suite, cannot load in the review environment, so the checkout wiring is covered by source checks only. Not verified: database, storage, browser, email. The fixes have not had a second independent review.
