# Batch B review: the request path in Vietnamese (commits a21e30d and 58944b9)

Independent read-only review of `a21e30d` (B1) and `58944b9` (B2) against their parent
`67024b9`, branch `feat/language-versions`. No source file was changed by this review.

## Verdict

- **Merge while held: approve.** No blocking finding. While `request` is not in
  `RELEASED_VI_SECTIONS`, the forms, the "received" pages, the private page and the emails
  read in English with the wording they had before. The low findings below can follow.
- **Release to customers: approve with fixes.** Before `request` is added to the released
  list: fix B-M1, decide B-M2, fix or accept B-M3, and get the founder's line-by-line read
  and counsel's answers to the questions at the end. The switch has never been flipped, in
  code or in a browser.

## What was checked, and how

| Check | Result |
|---|---|
| `npx tsc --noEmit` | passes |
| `npx eslint --max-warnings=0 src tests e2e` | passes |
| The two new test files and the seven edited ones, run one by one | all pass (130 tests) |
| `tests/custom-orders.test.ts`, `category-management*.test.ts`, `catalog-image-variants.test.ts` | pass |
| Suites that only run in CI (sharp, resvg, Prisma binaries) | not run here. Read instead: none of them imports a module these commits changed in behaviour. `checkoutSizeBadge` now calls `localizedSizeLabel`, which is the old body moved word for word |
| A browser, a build, a database, an email actually sent | not possible here; nothing below rests on them |

Not verified by anyone yet (the developer says the same): the proxy's new matcher entry on
Vercel, migration 0012 against a real Postgres, the released state in a browser.

## Findings

| Id | Severity | Where | What is wrong | Failing scenario | Suggested fix |
|---|---|---|---|---|---|
| B-M1 | Medium (release only) | `src/app/r/[token]/page.tsx:192,203`; admin request pages (no reference to `DesignRequestLocale` anywhere under the admin area) | Quote line names and the decline reason are shown as the founder typed them. The text doc tells the founder to type them in the customer's language, but admin does not show which language a request was sent in. | After release, a request sent from `/vi` gets a quote typed in English. The customer's page is Vietnamese with English price lines, on the screen where they accept a price. | Show the stored language on the admin request page (one read through `loadRequestSiteLocale`) before releasing. |
| B-M2 | Medium (release only; a decision) | `src/lib/custom-orders/emails.ts:173-184`; `src/app/r/[token]/page.tsx:101`; `src/i18n/release.ts` comment ("its page and emails turn Vietnamese on release") | A request sent from `/vi` while the section is held is stored as `vi`, but its customer read and ticked the English deposit and consent sentences (the event says `en@2026-12-01`). On release its private page and every later email switch to Vietnamese. | Customer sends from `/vi/custom/request` this week, reads the English deposit rule, ticks it. Release happens. The quote email and the deposit rule on the private page now arrive in Vietnamese wording they never agreed to. | Decide on purpose. Either keep it (they chose `/vi`), or show a request in the language of its recorded consent wording until the customer picks the other with `?lang=`. |
| B-M3 | Medium (evidence quality) | `src/lib/custom-orders/request-locale.ts:32,43`; `src/app/custom/request/actions.ts:58-59`; `src/app/design/[slug]/personalize/actions.ts:51-52` | The consent record is worked out on the server at the moment of the POST (the address the POST went to, and the release switch then). It is not what the page actually rendered. The wording date is a hand-kept constant with no test tying it to the sentences. | (a) A page rendered in English before a deploy that releases the section is submitted after it: the event says `vi@...`. (b) A consent sentence is edited later and `CONSENT_TEXT_DATE` is not: records point at the wrong wording. (c) A customer can post the English page's form to the `/vi` address by hand and be recorded as `vi` (harms only their own record). | Render the shown language and wording date into a hidden field, and record both it and the server's value (refuse or flag when they differ). Add a test that hashes the consent, deposit and terms sentences of both languages and fails until the date is changed. |
| B-L1 | Low | `src/lib/custom-orders/submit-request.ts:273`; same call in `submit-personalized.ts` | The port says `saveSiteLocale` must never throw, but the call site does not protect itself. The Prisma store does catch everything (`request-locale-access.ts:90`), so this cannot happen today. | A future or test store throws there: the request is already saved and its photos claimed, no email goes out, the customer is told "could not save", retries, and hits "already sent with another request" or creates a duplicate. | Wrap the call in `try/catch` at both call sites. |
| B-L2 | Low | `src/lib/custom-orders/request-locale-access.ts:90-96` | A locale write that fails for a passing reason is logged and never repaired. The same fact is in the "submitted" event, but nothing reads it back. | Database blip on the second write: a Vietnamese customer's request is English for good, and only a log line says so. | Fall back to the event's `siteLocale` when no row exists, or a one-off backfill script. |
| B-L3 | Low | `src/app/r/[token]/actions.ts:77` (compare `swap-actions.ts:76`) | The "busy" redirect of accept, approve and change drops the language being read; the photo swap keeps it. | Released: a Vietnamese request read with `?lang=en` hits the action limit. The redirect lands on the page, which redirects again to `?lang=vi`: Vietnamese body, and because this is not a full page load, the English header stays. | Read `lang` before `limited()` and pass it, as the swap action does. |
| B-L4 | Low | `src/app/r/[token]/page.tsx:79-107` | Released: every open of a Vietnamese request from an email (bare address) is two page requests, each counted against the 120 per hour view limit and each doing the token lookup. | A customer on a shared office address reaches the limit in half the visits; they get the not-found page. | Acceptable; or count the view after the redirect decision. |
| B-L5 | Low | `src/lib/custom-orders/form-state.ts:64-66`; `received/page.tsx:80-86`; `vi.ts:796` | The receipt cookie is now sent to two exact paths. Scope, flags (`httpOnly`, `secure` in production, `sameSite=lax`), lifetime (15 minutes) and seal are unchanged, and both paths are read by the same browser, so nobody new can read it. But the private link can now be shown on both addresses, and on every reload for 15 minutes, while the page says "it is shown here once". The claim was already loose before this batch. | Shared computer: the next person presses Back within 15 minutes, or the globe, and sees the link. | Reword ("shown only on this page, for a few minutes") or burn the receipt after the first read through a route handler. |
| B-L6 | Low | `src/lib/custom-orders/customer-text.vi.ts:50-66` | `STATUS_HEADLINE` copies the status sentences of `status.ts` by hand. The tests check that a Vietnamese sentence exists for each status, not that it still matches a changed English one. The `APPROVED` entry can never be shown (`customerHeadline` answers first). | Someone edits a headline in `status.ts`; the Vietnamese keeps the old promise and every test passes. | Keep the English each Vietnamese line was written for beside it and compare in a test (as migration 0011 does for stored text). |
| B-L7 | Low (note) | `src/app/custom/request/page.tsx:32`; `personalize/page.tsx:39,46`; `r/[token]/page.tsx:118,148`; `result-codes.ts:24` | Held behaviour changes the commit message does not list. None changes a sentence: the two form pages gain their own Open Graph card (English, own address); the private page's `<main>` gains `lang="en"`; an unknown result code is now matched by own entries only (a fix); the request's language is written to the new table from now on, and a database without migration 0012 logs one fixed line at most once a minute. | None harmful. | Add them to the plan's "as built" list. |
| B-L8 | Low | `src/lib/custom-orders/emails.ts:157-166` | The new plain-text part repeats the greeting with the customer's typed name unescaped (correct for plain text). Mail programs turn bare addresses in plain text into links. The HTML part already showed the same text. | Someone sends a request with a victim's email and a web address as the name: the shop's own email greets the victim with a clickable address. | Drop the name from the greeting when it contains `.`, `/` or `@` followed by letters, or greet without the name in the text part. |
| B-L9 | Low | `tests/language-versions-b2.test.ts`; `tests/custom-orders-workflow-schema.test.ts`; `tests/personalized-templates-schema.test.ts` | The released path of the private page, the proxy and `emailLocale` is never executed: those three call `isReleased("request")` with no way to pass a list, so tests cover the pure helpers and the held proxy only. Two edited assertions are a little looser than before (fields read by an action are de-duplicated; pages may import `customer-text` or `customer-words`). No test was otherwise weakened. | A mistake in how the page combines `drawn`, `asked` and `stored` once released would not fail a test. | Let `proxy`, the page's language decision and `emailLocale` take the released list as a value, and test the released path once. |
| B-L10 | Low | `docs/LANGUAGE_VERSIONS_CHECKLIST.md` row 27 | Rows 21 to 30 are accurate. One omission: a Personalized order's price line (`"<design title>, <size label>"`) is stored in English at submit and shown as stored; the plan says so, the checklist row does not. Also still English after release and unlisted in the row: the Terms page the consent box links to (the Terms row covers the page, not the link). | A Vietnamese Personalized page shows "Wedding Blessing, Medium · 4 × 6 in" as its only price line. | Add both to row 27 or 28. |

### Areas checked with no finding

- **Token safety on `/r/<token>`.** The proxy logs nothing. The only new log lines are two
  fixed sentences and an error code. `Referrer-Policy: no-referrer`, `Cache-Control: private,
  no-store` and `X-Robots-Tag: noindex, nofollow` still come from `next.config.ts` for every
  `/r/...` response, the redirect included; the page's metadata still sets `noindex` and
  `no-referrer`. No canonical, hreflang link tag or Open Graph address is emitted for the
  page. The language link's `href` is the same private address with `lang=en` or `lang=vi`
  and carries `referrerPolicy="no-referrer"`. The page's redirect is built from the token
  that has just resolved, a language that passed `isSiteLocale`, and a code that matches
  `^[a-z][a-z-]{0,30}$`; every other parameter is dropped. It fires only when the address has
  no valid `lang`, and its target always has one, so it cannot loop (`?lang=fr` included).
  `?lang=` is read only for a path matching `^/r/[^/]+/?$`; `/r/<token>/files/<id>` is
  marked English as before and the same route handler serves it. `/vi/r/...` still redirects
  to the one address, `/R/...` is still not a page, encoded paths under `/vi` are still
  refused. The mark chooses wording only.
- **Actions.** `validToken`, the rate limits, the workflow calls and the result codes are
  unchanged. The only additions are reading `lang` from the form and building the address
  through `privatePageAddress`. All fifteen existing codes match the new code pattern.
  `src/lib/custom-orders/workflow.ts` changed only where the headline and the two status
  words come from; `customerPageModel` gained a last parameter that defaults to English.
  No change to transitions, deposit maths, caps or what is stored, other than the new
  locale row and two keys in the "submitted" event.
- **English while held.** `customer-text.ts` has no diff. I compared the old sentences in
  the removed lines with `src/i18n/en.ts` for the forms, the "received" pages, the private
  page, the emails and the validation messages and found them identical, including the
  sentences that used to be built from parts ("Names is too long.", "The date can be at
  most {max} characters.", "You can send at most {max} reference images."). The verse
  occasions and the size and sides labels are unchanged in English (checked by running the
  comparison). No Vietnamese reaches a held page, form, validation message, upload message
  or email: each reads `sectionLocale("request", ...)`, `getSectionDictionary("request")`,
  `useSectionDictionary("request")` or `isReleased("request")`.
- **Validation.** Both languages use one builder; lengths, required fields, enums, regexes
  and the strict object are the same. The language reaches the server only as wording.
- **Upload route.** Only `answer()` changed: it adds `code` beside `error`. Validation,
  limits, origin check and storage are untouched. A test scans the route and its helpers and
  fails when a sentence has no code. An unknown code shows the route's sentence in English
  and the general sentence in Vietnamese.
- **Emails.** Language comes from the notice or the stored row, never from a request
  parameter, and is English while held. The link is the bare private address. Subject, HTML
  and text are built from the same words. Founder emails are unchanged. `lang` is a fixed
  `en` or `vi`. A text part beside the HTML part is normal structure and helps delivery.
- **Migration 0012.** Valid Postgres; table, key, default, cascade and column types match
  `schema.prisma`. The CHECK constraint is in SQL only, which Prisma cannot express. The
  three store functions run outside any transaction and catch every error.

## The commitment sentences

Compared `customer-text.ts` with `customer-text.vi.ts` and the dictionaries. Numbers,
percentages, conditions, the count of sentences and the plural branches agree everywhere.
I found no Vietnamese sentence that promises more or less. I read Vietnamese as a careful
non-native reader would; these need the founder's ear.

**"The deposit is kept" → "tiền đặt cọc không được hoàn lại".** Acceptable. Both say the
customer does not get the deposit back; neither says more. Two shades: the Vietnamese is
stated from the customer's side (no refund) where the English is stated from the shop's
(we keep it), and "không được" can also be heard as "may not be". It reads cleanly against
the next sentence ("... được hoàn lại"). The alternative in the text doc, "Thi Bút giữ lại
tiền đặt cọc", is closer word for word. The larger point is the word "đặt cọc" itself; see
counsel question 1.

### Questions for the founder (style and shade, not defects)

1. `NO_PAYMENT_NOW`: "chưa thu khoản tiền nào" says "no money is collected **yet**". The
   English has no "yet". Keep, or "không thu khoản tiền nào"?
2. Deposit rule, sentence 6: English "until the amount left to pay **would** fall under
   the floor"; Vietnamese "cho đến khi số tiền còn phải trả xuống dưới {floor}%" ("until it falls
   under"). The sentence beside the design (`changeDepositSentence`) keeps the conditional.
   Should the rule match it ("... cho đến khi việc đó làm số tiền còn phải trả xuống dưới...")?
3. "Số mặt in" for "Sides" says "printed sides"; the page elsewhere says the piece is
   engraved ("khắc"). "Số mặt" alone?
4. "quảng bá" for "marketing" (already your question 6 in the text doc).
5. B-M2 above: should a request sent from `/vi` before release turn Vietnamese on release?
6. B-L5 above: is "shown here once" what you want to say, given the link shows for 15
   minutes on both addresses?
7. The Personalized price line and your quote lines stay in the language they were typed or
   stored in. Acceptable for launch?

### Questions for counsel

1. "Đặt cọc" is a defined security in the Vietnamese Civil Code (2015, Article 328), with a
   default consequence when the party that received it does not perform. Does using that
   word, with "if we cannot deliver a design, your deposit is refunded", create a larger
   obligation than the English "deposit" under the law that governs these sales? Would
   "tiền trả trước" or an explicit sentence be safer?
2. The Vietnamese consent box links to Terms that exist in English only (the Terms page says
   so in Vietnamese). Is consent to English-only terms from a Vietnamese-language form
   adequate where these customers live?
3. The plan says the English text prevails where the two differ. The customer is told this
   on the Terms page only, not on the forms, the private page or the emails. Should the
   Vietnamese forms say it?
4. Is the consent record sufficient evidence of which wording was agreed to (B-M3), or
   should the exact sentences, or a hash of them, be stored with each request?
5. The photo consent says nothing about how long photos are kept (the text doc notes this
   too). Does the Vietnamese version need a retention sentence before it goes live?
