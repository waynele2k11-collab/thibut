# Translation checklist: what a visitor on /vi can still see in English

Date: 1 Dec 2026. Founder's request: "Support still in English in Vietnamese version. Audit
thibut, create the translation list and work from the list."

**How to read this.** One row per surface a customer can reach. *Done* means every sentence
on it goes through the dictionaries (`src/i18n/en.ts`, `src/i18n/vi.ts`). *Partly* means some
do. *English* means none do. The batch says when it is translated. A ticked box means built
and committed; it does not mean the founder has read the Vietnamese. Counts are from a script
that lists sentences in each file and were then checked by reading the file; treat them as
close, not exact. This file is the single list: update it when a surface changes.

How the audit was done: every route under `src/app` except `/adm` and `/api`; every component
those pages draw; server actions and API answers a customer sees; validation messages; status
sentences; customer emails; alt text and spoken labels; dates; and constants in `src/lib`
that reach the screen. Nothing was looked at in a browser (the dev server was not running).

## Summary

| # | Surface | Address | State | Batch |
|---|---|---|---|---|
| 1 | Header, phone menu, footer, language switch | every page | Done | L1 |
| 2 | Home page | `/` | Done | L1 |
| 3 | Not-found and error pages | any | Done | L1 |
| 4 | Collection and category pages | `/personal`, `/personal/...` | Done | L2 |
| 5 | Design page and Buy Now panel | `/design/<slug>` | Done | L2 |
| 6 | Verse Library | `/verse-library` | Done | L2 |
| 7 | How It Works | `/how-it-works` | Done | L2 |
| 8 | Custom Design page | `/custom` | Done | L2 |
| 9 | Cart and its answers | `/cart` | Done | L2 |
| 10 | Names of collections, categories, designs, products | everywhere | Done (typed in admin for new rows) | L2 |
| 11 | Support | `/support` | Done | A |
| 12 | About | `/about` | Done (English rewritten: founder to confirm) | A |
| 13 | Business Partners | `/business-partners` | Done | A |
| 14 | Orders | `/orders` | Done, except item titles and licence codes kept as the order stored them | A |
| 15 | Checkout | `/checkout` | Done. The payment route's refusals are said in Vietnamese by reason (row 32 for what is lost) | A |
| 16 | Checkout result | `/checkout/success` | Done; a buyer returning from Stripe still lands on the English address (row 35) | A |
| 17 | Site default title and description; the default shared-link card | pages that set none of their own | Done. The default card is English and names no address; every translated page has its own card | A |
| 18 | Shared pieces on translated pages | cart, checkout | Done | A |
| 19 | Terms | `/terms` | Stays English; Vietnamese title and note done | A |
| 20 | Legal | `/legal` | Stays English; Vietnamese title and note done | A |
| 21 | Custom request form | `/custom/request` | Built, **held back** (English until the `request` section is released) | B |
| 22 | "Request received" page | `/custom/request/received` | Built, held back | B |
| 23 | Personalize form | `/design/<slug>/personalize` | Built, held back | B |
| 24 | "Personalize received" page | `/design/<slug>/personalize/received` | Built, held back | B |
| 25 | Photo upload and photo swap messages | forms, private page | Built, held back | B |
| 26 | Validation messages | forms | Built, held back | B |
| 27 | Private order page and its actions | `/r/<token>` | Built, held back. Still English after release: quote line names and a decline reason (typed by the founder, shown as typed; admin now tells the founder when the customer reads Vietnamese); a Personalized order's price line ("<design title>, <size label>", stored in English when the request is made and shown as stored); the Terms page behind the forms' consent link (English only; a Vietnamese form says so beside the tick box) | B |
| 28 | Status, quote, deposit and consent sentences | forms, private page, emails | Built, held back. **Founder reads `docs/LANGUAGE_VERSIONS_B_TEXT.md` line by line before release** | B |
| 29 | Custom-order emails to the customer | email | Built, held back | B |
| 30 | The request remembering its language; `/vi` kept through form redirects | (data) | Done and live (not held): migration 0012; the language is the wording the customer ticked (English while held), with the version of that wording in the request's event; a form sent from `/vi` lands on `/vi/.../received`; admin shows the customer language | B |
| 31 | Shop order emails (confirmation, shipped, download) | email | English | C |
| 32 | Checkout answers from the payment route | `/checkout` button | English from the route; a Vietnamese page says the reason in Vietnamese by status. The route's exact sentence is not shown | C |
| 33 | Shared-link card (Open Graph) on L1, L2 and Batch A pages | shared links | Done (review A-M2). No picture on any card yet | A |
| 34 | Old Studio order rows on Orders and checkout | `/orders`, `/checkout` | Partly (plain labels done in A) | C |
| 35 | Stripe returns the buyer to English addresses | `/checkout/success`, and `/cart` on cancel | Not built | C |
| 36 | Download link answers | `/api/download` | English | C |

## Batch A: information pages

Built on 1 Dec 2026 (see "As built: Batch A" in `docs/LANGUAGE_VERSIONS_PLAN.md`). The text
for the founder to read is `docs/LANGUAGE_VERSIONS_A_TEXT.md`. A tick means built, not read.
What each item says below is what was found before the work. Fixes after the independent
review (`docs/LANGUAGE_VERSIONS_A_REVIEW.md`) are in the summary table above and in rows 32,
33, 35 and 36.

- [x] **11 Support** `src/app/support/page.tsx`. 23 sentences: heading, two cards, seven
  question cards (three order types; photos JPEG, PNG or WebP up to 4 MB; verses; proofs;
  order status by private link; shipping shown at checkout; business orders), title and
  description. The promises must mean the same in both languages.
- [x] **12 About** `src/app/about/page.tsx`. 33 sentences. **Decision needed:** half of this
  page still describes the old calligraphy studio (four steps ending in "wearable garments",
  a "Meaning Before Style" block about transliteration with an internal code "(INV-011)",
  "Explore the Gallery"). The page is not linked from the header or footer.
- [x] **13 Business Partners** `src/app/business-partners/page.tsx`. 22 sentences: heading,
  who we work with (7), what partners order (4), the "accounts are planned" note, two
  buttons, title and description. Also its `/vi` twin in the sitemap.
- [x] **14 Orders** `src/app/orders/page.tsx`, `loading.tsx`. 16 sentences plus the date
  ("en-US") and the order and fulfilment status words, which are the database's own codes
  shown in capitals (PAID, IN PRODUCTION...). The heading and description still talk about
  "Digital Library" and "300 DPI archival masters". The empty state says "Custom Design
  orders are handled by email for now", which is no longer true.
- [x] **15 Checkout** `src/app/checkout/page.tsx`, `CheckoutViews.tsx`, `CheckoutButton.tsx`,
  `checkoutLoader.ts`, `loading.tsx`. About 45 sentences a Buy Now customer can meet:
  heading, line badges, order summary, button, its two failure sentences, five "cannot check
  out" titles and messages, "Back to Cart", sides words, the made-to-order note. No change to
  what is charged or stored.
- [x] **16 Checkout result** `src/app/checkout/success/page.tsx`. 29 sentences across five
  states (thank you, not found, not completed, confirmed, still confirming).
- [x] **17 Site defaults** `src/app/layout.tsx`. Default title, description, shared-link card
  and the organisation description in the page data still say "Personalized Asian
  Calligraphy Artwork & Apparel". Wrong in English too.
- [x] **18 Shared pieces.** `src/components/catalog/CatalogThumb.tsx`: the spoken text
  "(picture no longer available)" on cart and checkout rows.
- [x] **19 Terms** and **20 Legal** `src/app/terms/page.tsx`, `src/app/legal/page.tsx`. 25
  and 13 sentences. They stay English (decision D5). To do: one short Vietnamese note at the
  top saying the English text is the one that applies, and the page title in Vietnamese.
  **Counsel:** both pages still describe the old marketplace (accounts, artist royalties,
  "cultural generator", moderation pipelines). Not changed here.

## Batch B: the request path

**Released 17 Dec 2026** on the founder's instruction ("now"): `request` is in
`RELEASED_VI_SECTIONS`. Rows 21 to 29 now read in Vietnamese on `/vi`. Requests made before
the release stay in English. What follows describes the batch as it was built and held.

Built on 1 Dec 2026 and **held back**: the section is `request` in `src/i18n/release.ts` and
it is not in `RELEASED_VI_SECTIONS`. While it is held, rows 21 to 29 read in English exactly
as before, on `/vi` addresses too. Releasing it is one word, after the founder has read
`docs/LANGUAGE_VERSIONS_B_TEXT.md`. A tick below means built and committed, not released.

- [x] **21 Request form** `src/app/custom/request/page.tsx`,
  `src/components/custom/CustomRequestForm.tsx`: every label, hint, choice, consent box and
  button from `requestPage` and `requestForm`; the deposit rule from customer-text. Collection,
  occasion, size and reference-design names are shown in the page's language; what the form
  posts (slugs, ids) is unchanged.
- [x] **22 Request received** `src/app/custom/request/received/page.tsx` (`received`).
- [x] **23 Personalize form** `src/app/design/[slug]/personalize/page.tsx`,
  `src/components/custom/PersonalizeForm.tsx` (`personalizePage`, `personalizeForm`).
- [x] **24 Personalize received** `.../personalize/received/page.tsx`.
- [x] **25 Uploads and swaps** `PhotoTicketField.tsx`, `PhotoSwapForm.tsx`, `upload-image.ts`.
  The upload route has one address for both languages; it now answers with a short code
  beside its English sentence and the browser says the sentence for that code in the page's
  language (`src/i18n/uploadText.ts`, section `uploads`). `upload-rules.ts` and
  `upload-file.ts` are unchanged; a test reads every sentence they can answer with and
  requires a code for each.
- [x] **26 Validation** `request-form.ts`, `personalize-form.ts`, `submit-request.ts`,
  `submit-personalized.ts`: every refusal is read from `formErrors` (or customer-text) in the
  language the form was shown in, passed in as a value. `size.ts` keeps its English table
  for admin.
- [x] **27 Private order page** `src/app/r/[token]/page.tsx`, `actions.ts`,
  `swap-actions.ts`, `result-codes.ts` (`privatePage`). One address; shown in the request's
  language; `?lang=en` or `?lang=vi` reads it in the other for that visit.
- [x] **28 Status, quote, deposit and consent sentences**
  `src/lib/custom-orders/customer-text.vi.ts`: the Vietnamese of every name in
  `customer-text.ts`, plus the status headlines and status words of `status.ts`.
  `customer-words.ts` hands back one or the other. **Founder:** these are promises; the
  line-by-line read is the condition for release.
- [x] **29 Custom-order emails** `src/lib/custom-orders/emails.ts` (`requestEmails`, and the
  Personalized kinds in customer-text): subject, HTML and a plain-text part, in the request's
  language. Emails to the founder stay English.
- [x] **30 Language of a request.** Table `DesignRequestLocale` (migration 0012) holds the
  request's language: the wording its customer was shown and ticked, never the address
  alone (English for every request while the section is held, and those stay English). The
  "submitted" event records the address, the language and the exact version of the wording
  (a fingerprint of the sentences and a date). A form sent from `/vi` lands on the `/vi`
  "received" page, and the receipt is readable at that one address for 15 minutes. Admin
  shows the customer language on the list, the request and the tools. This part is live
  whether or not the wording is released. (Review fixes: plan, "Fixes after review".)

Still English on these surfaces after release, and why:
- Quote line names and the decline reason: typed by the founder in admin, shown as typed.
- A Personalized order's price line ("<design title>, <size>") is stored when the request
  is made, in English, and shown as stored.
- The email subject line of "Request a Quote" on a design page (L2, on purpose).
- A custom size is shown as "76 x 76 mm (3 x 3 in)" in both languages.

## Batch C: everything else found

- [ ] **31 Shop order emails** `src/lib/email.ts` (25): order confirmed, order shipped,
  digital download. The order does not record a language today; needs item 30's idea applied
  to orders, or the buyer's page language passed at checkout. Goes with payments (Phase 1b).
- [ ] **32 Payment route answers** `src/app/api/checkout/route.ts` and
  `src/lib/services/CheckoutService.ts`: the sentence shown under the Pay button when the
  server refuses. API routes have no `/vi` address, so the route does not know the page's
  language and answers in English. Since the Batch A review a Vietnamese page says the
  reason in Vietnamese, chosen from the route's answer (`payRefusalText`): item not
  available, design now Personalized, too many attempts (429), online payment not open yet
  (503), and a general sentence for the rest. Left as it is on purpose (review A-L1): the
  route's exact sentence is not shown in Vietnamese, so a rarer reason (a bad quantity, a
  cart already checked out) reads as the general sentence. To finish: the route answering in
  the page's language, with the payment work.
- [x] **33 Shared-link card.** Every translated page (collection, category, design, Verse
  Library, How It Works, Custom Design, cart, Support, About, Business Partners, Orders,
  checkout and its result) sets its own card: its own address, title, description and
  language (`pageCard`, `sectionCard`). Terms and Legal carry an English card at the English
  address. The default card, for a page that sets none, is English and names no address.
  Not done: no card has a picture.
- [ ] **35 Return from Stripe.** The payment service sends the buyer back to
  `/checkout/success` after paying and to `/cart` after cancelling, both English addresses,
  so a Vietnamese buyer sees those pages in English although their Vietnamese exists.
  Left as it is on purpose (review A-L10): both addresses are set in the payment code, which
  this work does not touch (Phase 1b).
- [ ] **36 Download link answers** `src/app/api/download/route.ts`,
  `src/lib/services/DigitalDownloadService.ts`: a download link on `/orders` or the result
  page that has expired, been revoked or been used too often opens a bare English answer
  ("Invalid download token", "Too many download requests..."). Only the paused Studio's
  digital items have such links.
- [ ] **34 Old Studio rows**: on `/orders` and `/checkout`, rows made by the paused Studio
  show English labels (placement, colour, "Calligraphy Script", licence permissions). No new
  such row can be created. Batch A translated the plain labels; still English: the Studio's
  placement words ("Front Center"...), colour names, the licence card's name and permission
  list, the licence type code on `/orders`, and the Studio's own three checkout refusals
  (a Vietnamese page shows the general "Chưa thể thanh toán" for those).

## Not to be translated

| What | Why |
|---|---|
| "Thi Bút", "ThiBút", 詩筆 | The brand name |
| The English line of each verse | It is the English meaning, shown on purpose beside the Vietnamese |
| Terms and Legal body text | Decision D5: English is the text that applies, until counsel agrees a translation |
| Admin (`/adm/admin`), admin emails, logs | Decision D7 |
| What is written on an order, a cart row, a Stripe line or the ledger | Records stay in English so they can be read and matched later |
| Prices, measurements, order and request numbers | Same in both languages |
| Quote-request email subject | English, so the founder can find the design |
| `/artists`, `/licensing`, `/cultural-guide`, `/create`, `/gallery`, `/studio`, the four calligraphy-tradition pages | They redirect away; no visitor reads them. Their old text is still in the repository |
| `src/components/home/Hero*.tsx`, `src/components/marketing/HeroCreatorWidget.tsx`, `src/components/creator/CreatorStudioControls.tsx`, `src/components/gallery/*` | Not reachable: nothing draws the Hero components, and the others are drawn only by the redirected pages above. Old English text; skip them in the next audit unless a page starts using one |

## To check (could not tell from the code alone)

- Batch B: the admin request page does not show which language a request was sent in, so
  the founder cannot tell from admin whether to type a quote line or a decline reason in
  Vietnamese. (The language is in the `DesignRequestLocale` table and in the request's
  "submitted" event.) Worth adding to admin before or with the release.
- Batch B: `src/lib/custom-orders/templates.ts` and `template-rules.ts` hold sentences for
  the admin's template screens; none was found reaching a customer.

- On `/orders`, `/checkout/success` and the checkout rows of old Studio items, the item's
  title is the one the order or cart stored, in English. Buy Now rows on `/checkout` do show
  the Vietnamese design and product names.
- **Decided in the review, founder to confirm:** an order's date on `/orders` is shown in the
  business's time zone (America/Chicago) for every visitor and in both languages. It was the
  server's date (UTC), so an evening order was listed under the next day.
- Whether any customer can still reach `/checkout?sessionId=...` (the paused Studio's
  checkout). If not, its five English refusals never show.
- Whether `sendDigitalDownloadEmail` is still sent to anyone.
- `src/lib/pricing/quote.ts` raises sentences such as a quantity limit; some reach the cart
  and checkout as an "Item Unavailable" message. Batch A shows a general Vietnamese sentence
  for any it has no wording for.
- Status words on `/orders` come from the database's codes; the full list of codes a Buy Now
  order can show was taken from the schema, not from real orders.
