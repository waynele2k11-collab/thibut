# Review: Batch A of the language versions (commits 023745e and e02b229)

**Verdict: approve with fixes.** Nothing in the money or order path changed. No finding is high. Five medium findings should be fixed or decided before the `info` section is shown to customers; the low ones can follow.

Reviewed read-only on 1 Dec 2026, branch `feat/language-versions`, parent `a46e2ba`. Nothing was looked at in a browser, and no database, network or build was available.

## What was run

| Check | Result |
|---|---|
| `npx tsc --noEmit` | Pass |
| `npx eslint --max-warnings=0 src tests e2e` | Pass |
| The three language test files | 60 of 60 pass |
| The 16 test files that read a file this commit changed | 208 of 210 pass. The two failures are `tests/checkout-cart-studio.test.ts` (cannot load: the Linux `sharp` binary is missing here) and the QA end-to-end test in `tests/qa-audit-verification.test.ts`. Both are on the known list for this VM. |
| The full suite | Not completed here (it exceeds the time limit of one call). |

**CI risk for the suites that cannot run here.** Five suites replace `next/headers` with a stub that has only `cookies`: `calligraphy-ai-inngest`, `security-auth`, `print-master-fonts`, `qa-audit-verification` and `checkout-cart-studio`. None of them imports a file this commit changed. They load `src/app/api/*` routes, `src/app/actions/*`, `src/proxy.ts` and `src/lib/*`, and the commit touches none of those. The new `headers()` readers (`getSectionDictionary` in the pages) are therefore never loaded by them. I see no way for these commits to break them in CI.

## Money and order path: what changed, exactly

`git show e02b229 --stat` lists no file under `src/lib`, `src/app/api` or `src/app/actions`. `CheckoutService.ts`, the checkout route, the cart actions, the pricing code and the Stripe call are byte-identical to `a46e2ba`.

| File | What changed | What did not |
|---|---|---|
| `src/app/checkout/checkoutLoader.ts` | One optional field on the display type and one object literal that fills it for a Buy Now row (`catalogRefs`: design id and slug, product id and slug). 11 added lines, none removed. | Every query, ownership check, quote, shipping amount, refusal and the `checkoutPayload`. |
| `src/app/checkout/page.tsx` | `metadata` became `generateMetadata` (still `noindex`). On `/vi` only, two extra reads of stored Vietnamese names (`loadVietnameseText`, which never throws). The rows are copied with `designTitle`, `productTitle`, `variantBadge` and `placementLabel` replaced for display. Refusal title, message and back label go through the lookup. | Totals are summed from `line.quote`, the same object as before (the copy is a spread). `checkoutPayload` is passed to the button untouched. `catalogRefs` is read nowhere else (`grep` confirms, and a test asserts it for the route, the service and the cart action). |
| `src/app/checkout/CheckoutViews.tsx` | Literals replaced by dictionary keys; a `t` prop added to each view. | Every amount shown, every condition. |
| `src/app/checkout/CheckoutButton.tsx` | Labels from the dictionary. On a Vietnamese page the server's error sentence is replaced by a general one (finding A-M1). | The request: same address, method, headers and body. The redirect to `parsedObj.url`. |
| `src/app/checkout/success/page.tsx` | `metadata` became `generateMetadata` (still `noindex`); literals replaced; two sentences filled by `fillRich`; the status word goes through `orderStateText`. | Reading and trimming of `session_id` and `order`, the Stripe lookup, `ownsOrder`, the refusal branch, download token creation, the paid test, the refresh link. A Vietnamese name cannot enter here: titles still come from `item.snapshot`. |
| `src/app/orders/page.tsx` | `metadata` became `generateMetadata` (still `noindex`); literals replaced; the date uses `vi-VN` on `/vi`; states go through `orderStateText`. | The cookie and session reads, the order query and its `where`, download token creation, device trust. |

A Vietnamese name cannot be stored on an order or sent to Stripe: the Stripe line name is built in `CheckoutService.ts:1109` from the database's `design.title` and `product.name`, and that file did not change. The localized names exist only in the page's display copy.

## Findings

| Id | Severity | Where | What is wrong | Failing scenario | Suggested fix |
|---|---|---|---|---|---|
| A-M1 | Medium | `src/app/checkout/CheckoutButton.tsx:35,62-65` | On a Vietnamese page every refusal from `/api/checkout` is shown as "Chưa thể bắt đầu thanh toán. Xin quý khách thử lại." The real reason is dropped, and the sentence tells the customer to retry when retrying cannot help. The plan and checklist row 32 disclose this; I rate it higher than they do because Stripe is not configured yet, so the first thing every `/vi` buyer meets is this sentence. | (1) A design in the cart was switched to Personalized: the route answers 409 with a fixed sentence; the `/vi` buyer is told to try again, forever. (2) 429 rate limit: told to try again at once. (3) 503 "Payment service is not configured": told to try again. | Without touching the route: choose the Vietnamese sentence by HTTP status (409: "an item is no longer available, please return to the cart"; 429: "please wait a moment"; 5xx: "payment is not available right now"), and map the two fixed 409 sentences by exact lookup as `cartErrors.ts` already does (`templateRefused` is already in both dictionaries). Keep `payFailed` as the last resort. |
| A-M2 | Medium | `src/app/layout.tsx:33-40` | The default canonical was removed "so a page does not claim to be the home page", but the shared-link card kept in the same block still does: `openGraph.url` is `https://thibut.com` and `openGraph.title` is the site default. Only `src/app/page.tsx` sets its own `openGraph`; every other page inherits this one whole. Present before this commit, but the block was rewritten here and hand test 7 in the plan asks the founder to test exactly this. | Share `/vi/support` (or any design page) in a chat app or on Facebook: the card shows the site title, and platforms that follow `og:url` attribute the share to the home page. | Drop `url` from the layout's default card (the tag is then left out), or have each page pass its own address, as checklist row 33 plans. Reword hand test 7 until then. |
| A-M3 | Medium | `tests/language-versions-a.test.ts:218-231` | The "no English sentence" guard is much weaker than its name and its comment. Verified by running its function: it misses JSX text beside any `{expression}` (`<p>Tracking number: {x}</p>`), text containing `?`, `;`, `(` or an entity (`<p>Order History &amp; Library</p>`, `<p>Need help? Email us</p>`), two-word literals (`"Return Home"`, `aria-label="Close dialog"`), single-quoted strings, template literals with a variable, and anything starting in lower case. It also does not cover `layout.tsx`, `CatalogThumb.tsx`, the two `loading.tsx` files or the frames of Terms and Legal. It can fail falsely: `console.error("Failed to load the orders page")` in one of the eight files is reported as customer text. It is deterministic (reads files only), so it cannot flake in CI. | A later edit adds `<p>Tracking number: {n}</p>` to the Orders page. The guard passes and `/vi/orders` shows English. | Lower the bar to any JSX text node with one alphabetic word of three letters or more after removing `{...}`, include single quotes and `aria-label`/`alt`/`title`/`placeholder` values of any length, exempt `console.*` arguments, and keep an explicit allow-list. Or state in the test title that it is a partial check. |
| A-M4 | Medium | `src/i18n/en.ts:350`, `src/i18n/vi.ts:350` (`support.contactBody`) | "Include your order link if you have one" asks customers to e-mail a secret. The `/r/<token>` link is the only credential for the private page, and that page can accept a quote, approve a design, ask for a change and swap a photo (`src/app/r/[token]/actions.ts:80,92,99`, `swap-actions.ts:56`). E-mail is forwarded, quoted in replies and kept in a shared support mailbox. The developer flagged it for the founder in the text document; the sentence now exists in two languages. | A customer forwards the thread to a relative, or a support reply quotes the link to a mistyped address: whoever holds it can approve the design or accept the quote. | Ask for the request number instead (every request has one and the private page shows it): "Include your request number if you have one." / "Nếu đã có mã yêu cầu, xin ghi kèm." Founder to approve the wording. |
| A-M5 | Medium | `tests/language-versions-a.test.ts:117-124`, `src/i18n/checkoutText.ts:25-35` | The lookup test runs one way only: every dictionary entry must exist in the loader. Nothing fails when the loader has a refusal the dictionary lacks. Three already do: "Personalization Session Not Found", "Unauthorized Session", "Product Variant Required" (`checkoutLoader.ts:539,553,623`). They are the paused Studio's, so this is by design today, but a new Buy Now refusal would silently become the general sentence. Editing the wording of a mapped title does fail the test (good). | A developer adds `title: "Shipping Unavailable"` to the cart path. All tests pass; `/vi` shows "Chưa thể thanh toán ... quay lại giỏ hàng và thử lại", which does not say why. | Add a test that extracts every `title: "..."` of a `status: "empty"` return in the loader and requires each to be a dictionary key or on a short named list of Studio-only titles. |
| A-L1 | Low | `src/i18n/checkoutText.ts:33-35` | A known title with a variable message gets the standing message. For "Item Unavailable" the loader passes a pricing check's own sentence (`checkoutLoader.ts:421`), for example `Invalid item quantity: 0`; `/vi` then says an item "is no longer available". Never empty, never English, and the next step (go back to the cart) is the same. Disclosed. | A row with a bad quantity: the Vietnamese page names the wrong cause. | Acceptable for now. Fold into A-M5's test so the case stays visible. |
| A-L2 | Low | `src/i18n/vi.ts` `checkout.emptyGenericBody` | The general sentence tells the customer to return to the cart. For the Studio's three refusals there is no cart. Reachable only through old Studio links. | An old `/vi/checkout?sessionId=...` link. | Leave, or drop "quay lại giỏ hàng". |
| A-L3 | Low | `src/app/orders/page.tsx:89-91` | (a) `vi-VN` with `dateStyle: "medium"` prints "1 thg 12, 2026" (verified in Node), so the line reads "Đặt ngày 1 thg 12, 2026". (b) No `timeZone` is given, so the date is the server's (UTC on the host); this was so before the commit. No hydration risk: the page is a server component and nothing formats a date in the browser. | An order placed at 6 pm in California on 1 Dec is listed as placed on 2 Dec. | Use `dateStyle: "long"` for Vietnamese ("1 tháng 12, 2026"). Decide on a fixed `timeZone` for both languages. |
| A-L4 | Low | `src/i18n/vi.ts:474-475` | FULFILLED is "Đã giao đủ" and PARTIALLY_FULFILLED is "Đã giao một phần": both say *delivered*. The English says "Fulfilled". No code sets either status today (`grep` finds only readers), so nothing shows yet. | If FULFILLED is later set at dispatch, `/vi/orders` tells the customer the parcel has arrived. | "Đã hoàn tất xử lý" / "Đã xử lý một phần", or decide what the status means first. Listed for the founder as item 7 already. |
| A-L5 | Low | `src/i18n/checkoutText.ts:75` | `words[code] ?? fallback` reads through the prototype: a code such as `constructor` or `toString` returns a function, which React cannot draw. Codes come from a database enum, so it is not reachable today. | None with the current schema. | `Object.prototype.hasOwnProperty.call(words, code)`, as `fill` does. |
| A-L6 | Low | `src/components/catalog/CatalogThumb.tsx:25` | The placeholder's spoken label is read from the `info` section, but the component is also drawn on the cart, which belongs to `shopping`. | `info` held back, `shopping` released: `/vi/cart` is Vietnamese except this one label. | Read it with `useSectionDictionary("shopping")`, or move the key. |
| A-L7 | Low | `src/app/layout.tsx:38` | `og:locale` is `vi_VN` on every `/vi` address while `info` is released, including pages whose text is English (Terms, Legal, the Batch B forms). It also follows `info` rather than each page's own section. | Sharing `/vi/terms`: the card claims Vietnamese content. | Harmless next to A-M2; fix together. |
| A-L8 | Low | `src/app/about/page.tsx:38,55` | The rewrite dropped the `<span lang="vi">` around "Thi Bút" in two English sentences, so a screen reader on the English page reads the name with English rules. | English `/about` with a screen reader. | Fill the name through `fillRich` with a `lang="vi"` span. |
| A-L9 | Low | `src/i18n/en.ts:373,457`, `src/i18n/vi.ts:373,457` | "Each custom order has a private link" (Support, and the Orders empty state). Personalized orders get the same private link (`submit-personalized.ts:166-189`). The Vietnamese "đơn thiết kế riêng" is the menu name of Custom Design, so it excludes Personalized more clearly than the English does. | A Personalized customer reads Support and concludes there is no status page for the order. | "Each Personalized or Custom order has a private link..." in both languages. |
| A-L10 | Low | `src/lib/services/CheckoutService.ts:1146,1149` (unchanged) | Stripe returns the buyer to `/checkout/success` and, on cancel, to `/cart`, both English. The Vietnamese result page built here is therefore not reached from a payment. Row 35 discloses the success address; the cancel address is not mentioned. | A `/vi` buyer cancels on Stripe and lands on the English cart. | Add the cancel address to row 35. Changing either address belongs to the payment phase. |
| A-L11 | Low | `src/app/layout.tsx:74` (unchanged line in a rewritten block) | The organisation data names `https://thibut.com/logo.png`. `public/` holds `thibut-logo.png` and there is no `logo.png` route. | Search engines fetch a logo that answers 404. | Point it at the real file. |

## What was checked and found sound

- **Authorization.** `/orders` and `/checkout/success` decide who sees an order exactly as before; the diff in both files is wording only. `tests/admin-sign-in-wiring.test.ts` still pins the ownership rule and the refusal branch, and passes.
- **Stripe return parameters.** `session_id` and `order` are read, trimmed and used as before.
- **`src/i18n/rich.tsx`.** Templates come from the dictionaries, values are React nodes, and nothing uses `dangerouslySetInnerHTML`, so interpolated values are escaped by React. `fill` replaces in one pass with a function, so a title containing `{order}` or `$&` is not expanded again.
- **Removing the default canonical.** Every indexable customer page sets its own canonical. The pages left without one are all `noindex` (cart, checkout, checkout result, orders, the two "received" pages, the private link) or redirected by `next.config.ts` (`/artists`, `/licensing`, `/cultural-guide`, `/create`, `/gallery`, `/studio`, the four tradition pages). Before, the `noindex` pages carried a canonical of `/`, a contradictory signal, so this is an improvement. Untranslated Batch B pages under `/vi` keep an English canonical (`/custom/request`, the personalize form) or are `noindex`.
- **Terms and Legal.** Canonical is the English address in both languages, no hreflang, no `/vi` sitemap entry. `<main lang="en">` inside `<html lang="vi">` with the note marked `lang="vi"` is correct. With `info` held back the note and the attribute disappear.
- **Release switch.** With `info` removed, `sectionLocale` returns English for every page and client component of this batch, `sectionAlternates` returns the English canonical without alternates, and the sitemap lists `/support` and `/business-partners` once. The Pay button shows the server's English sentence again.
- **Support facts.** JPEG, PNG, WebP and 4 MB match `upload-rules.ts:22-23` (HEIC, AVIF, GIF, SVG and PDF are refused there). Shipping is shown on `/checkout` before payment (a US flat rate). "Six steps" matches the Custom page. Both languages state the same facts and neither promises a delivery time.
- **Dictionaries.** Keys and `{marks}` are identical across the whole of `en.ts` and `vi.ts` (checked over every leaf). "quý khách" is used throughout Support, Orders, checkout and the result page, with no "bạn". I found no missing tone marks and no English left in `vi.ts` apart from brand and technical words (Stripe, Studio, PNG, DPI, logo, salon, resin).
- **Tests.** The edits to the two older test files update lists to the new state and weaken nothing.
- **e2e.** `e2e/smoke.spec.ts` depends on no changed text. It loads `/business-partners` for hydration and CSP only. The one text it needs from this batch, the heading "Payment Confirmed", is unchanged and sits in a test marked `fixme`.

## Checklist accuracy (023745e, as updated by e02b229)

Sampled 14 customer-reachable files against the stated state, using a stricter scan than the guard (any JSX text, any `aria-label`, `alt`, `title` or `placeholder`, quoted sentences) and then reading the hits.

| File | Checklist says | Found |
|---|---|---|
| `src/components/layout/HeaderNavClient.tsx` | Done (row 1) | Correct. The English `DEFAULT_NAV_LINKS` are never used: `Header.tsx` always passes `links`. |
| `src/app/not-found.tsx`, `src/app/error.tsx` | Done (row 3) | Correct. |
| `src/app/global-error.tsx` | Done (row 3) | Correct. It takes the language from the address because it replaces the layout. |
| `src/app/cart/page.tsx` | Done (row 9) | Correct. |
| `src/app/design/[slug]/page.tsx` | Done (row 5) | Correct. The quote e-mail's English subject is listed under "Not to be translated". |
| `src/app/verse-library/page.tsx`, `src/app/custom/page.tsx` | Done (rows 6, 8) | Correct. |
| `src/app/orders/page.tsx` | Done except titles and licence codes (row 14) | Correct. The licence type code is still drawn as stored (lines 313-316). |
| `src/app/orders/loading.tsx`, `src/app/checkout/loading.tsx` | Listed under rows 14 and 15 | They contain no text at all. Accurate, but they add nothing to the counts. |
| `src/app/custom/request/page.tsx`, `src/components/custom/CustomRequestForm.tsx` | English (row 21) | Correct. |
| `src/app/r/[token]/page.tsx` | English (row 27) | Correct. |
| `src/components/custom/PhotoTicketField.tsx` | English (row 25) | Correct. |
| `src/components/home/Hero*.tsx`, `src/components/marketing/HeroCreatorWidget.tsx`, `src/components/creator/CreatorStudioControls.tsx` | Not mentioned | Old English text, used only by redirected pages. The "Not to be translated" table names the pages but not these components; a line there would stop the next audit from finding them again. |
| `src/app/api/download/route.ts`, `src/lib/services/DigitalDownloadService.ts` | Not mentioned | **Missed.** A download link on `/vi/orders` or `/vi/checkout/success` that is expired, revoked or rate-limited opens a raw English JSON answer in the browser ("Invalid download token", "Too many download requests..."). Digital items belong to the paused Studio, so it is a Batch C row, not urgent. |
| `src/app/layout.tsx` shared-link card | Done (row 17) | **Incomplete.** The description is translated, but the card's address and title are the home page's on every page (A-M2). Row 33 mentions the missing per-page card, not the wrong address. |

Other points:

- **Row 35** names the Stripe success address only; the cancel address also returns to English (A-L10).
- **Not mentioned anywhere:** the date's time zone on Orders (A-L3), and that the Vietnamese "private link" sentences leave out Personalized orders (A-L9).
- **Confirmed correct:** rows 31 and 32 (shop e-mails and the payment route's sentences are English), the redirect table, and the statement that the three Studio refusals show the general Vietnamese sentence.
- I found no cookie or consent banner, no Open Graph image file, no PDF text and no customer-facing `alert` or toast outside the paused Studio and gallery, so nothing is missing for those.

## Questions for the founder

**About page: statements the business must be able to keep.** The English was rewritten, so these are new promises in both languages.

1. "Made by Hand" / "Làm thủ công", with "Each piece is cast to order and checked before it ships." Is every piece hand-cast, and is each one inspected?
2. "On every personalized or custom piece we check the wording with you on the proof before anything is made." "Every" and "before anything is made" are absolute.
3. "What we check with you": Vietnamese spelling and tone marks; names and dates; how a verse is broken into lines. The last two are new (the developer's own question 2).
4. "crystal-look keepsakes" / "kỷ vật trong như pha lê" in the About lead and the site title, without the word "resin". The site description says resin; the About lead and the browser title do not. Could a customer take it for crystal or glass?
5. Site description: "gifts for family, weddings and remembrance, recognition pieces and décor". Are all of these on sale today?
6. Removed and not replaced: the old explanation of phonetic, literal and poetic renderings and the "David" example. Confirm it should go.

**Vietnamese wording: style doubts, not errors.**

7. "kỷ niệm chương" for "recognition pieces" (Support, Business Partners, site description). It usually means a commemorative medal or plaque. Is that the product?
8. Business Partners: "Quà mừng hoàn tất mua nhà, ghi căn nhà, họ gia đình và ngày tháng". "ghi căn nhà" reads oddly for "with the home". Perhaps "có hình căn nhà"?
9. Checkout: "giá đã được máy chủ xác nhận" (server-verified pricing) and "Phiên không khả dụng" (Session Unavailable) are technical. Would "giá chính thức" and "Không mở được giỏ hàng này" serve better?
10. Register: "quý khách" on Support, Orders and checkout; "bạn" on About, the site description, the home page and the Custom page; "quý vị" on Business Partners. Support links straight to the Custom page, so one customer meets both forms. Is that intended?
11. Support: the badge "Trợ giúp & Hỗ trợ" sits directly above the heading "Hỗ trợ". Keep both?
12. Order states "Đã giao đủ" and "Đã giao một phần" (A-L4): delivered, or processed?
13. Orders date: "Đặt ngày 1 thg 12, 2026" or "Đặt ngày 1 tháng 12, 2026" (A-L3)?

**Decisions.**

14. Support: ask for the request number instead of the order link (A-M4)?
15. The Orders lead says "Orders you placed from this browser". The page also has a "Signed in as {email}" line for an account. Can a customer sign in today? If so the lead is wrong for them.
16. Terms and Legal in English only for Vietnamese-speaking customers: for counsel, together with the rest of those pages, as the developer already notes.
