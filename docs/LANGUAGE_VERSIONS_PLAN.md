# Plan: English and Vietnamese versions of the shop

Date: 30 Nov 2026. Status: phase L1 built (see "As built: L1" at the end); L2 to L4 not started. Founder's request: "plan on 2 versions,
English and Vietnamese; add an earth icon to switch the languages."

## Where we are

- The whole site is English. `<html lang="en">` is fixed in `src/app/layout.tsx`. There is no
  translation set-up and no language switch.
- Vietnamese exists only as content: the Verse Library, and "Language on the piece" on the
  request form (English, Vietnamese or both). Neither changes the language of the site.
- Body text uses the Inter font loaded with Latin letters only (`src/fonts/index.ts`), so
  Vietnamese tone marks in body text would fall back to another font today. Headings
  (Playfair) already include Vietnamese.

## What the visitor gets

- An earth (globe) icon in the header, on desktop and in the phone menu, with the other
  language's name beside it: "Tiếng Việt" on English pages, "English" on Vietnamese pages.
- Pressing it shows the same page in the other language. It does not go back to the home page.
- The choice is remembered on that device for a year.
- A customer who sends a request in Vietnamese gets the private order page and the emails in
  Vietnamese.

## Decisions for the founder

Decided 30 Nov 2026: the founder answered "proceed 1-5", so D1 to D5 stand as recommended
below. D6 and D7 were stated as fixed in the plan and were not questioned.

| # | Question | Recommendation |
|---|---|---|
| D1 | Addresses | English stays as it is (`/personal`). Vietnamese is the same address with `/vi` in front (`/vi/personal`). Shared links keep their language and search engines can list both. |
| D2 | First visit | Show English. Do not redirect by browser language. If the browser asks for Vietnamese, show one small line "Xem trang này bằng tiếng Việt" once. |
| D3 | Who writes the Vietnamese | Claude drafts every sentence; the founder reads and corrects it before it goes live. No machine translation goes live unread. |
| D4 | How we address the customer | "Quý khách" on forms, order pages and emails; warmer wording on the home page. Founder to confirm. |
| D5 | Terms and Legal pages | Vietnamese translation with a line that the English text governs. Needs counsel's agreement; until then these two pages stay English with a short Vietnamese note. |
| D6 | Prices and shipping | US dollars and the same shipping rules in both languages. |
| D7 | Admin | Stays English. |

## How it will be built

| Part | Approach |
|---|---|
| Addresses | `src/proxy.ts` recognises `/vi/...`, shows the same page as the English address and marks the request as Vietnamese. Pages are not moved into a new folder, so admin, API routes and existing links are untouched. `/adm`, `/api`, `/r/<token>` files and `/catalog-image` are never prefixed. |
| Reading the language | One function, `getLocale()`, for server pages and one hook for client components. One `localePath()` helper so every internal link keeps the visitor's language. |
| Text | Two typed files of sentences, `src/i18n/en.ts` and `src/i18n/vi.ts`, with the same keys. The type check fails if a Vietnamese sentence is missing. No new library. |
| Text in the database | Category names and taglines, design titles and descriptions, product and size names get an optional Vietnamese field, edited in admin beside the English one. Empty means the English text is shown. One migration (0011). |
| Custom orders | The request stores the language it was sent in (same migration). `customer-text.ts`, the private order page and `emails.ts` take that language. |
| Verse Library | Already has both languages. On Vietnamese pages the Vietnamese line leads and the English meaning follows. |
| Search engines | `<html lang>` follows the language; each page names its other-language twin (`hreflang`); the sitemap lists both. Titles and descriptions are translated. |
| Fonts | Add the Vietnamese letter set to Inter. Check every text size for clipped tone marks (line height). |
| Dates and money | Dates in the page's language; prices stay "$99.00". |

## Order of work

| Phase | What | Founder input |
|---|---|---|
| L1 Foundation | `/vi` addresses, globe switch, remembered choice, `<html lang>`, fonts, header, footer, home page | D1, D2, D4; read the home page draft |
| L2 Shopping pages | Collections, design page, Verse Library, How It Works, Custom Design page, cart; Vietnamese fields in admin for categories and designs | Enter or approve Vietnamese names for categories and designs |
| L3 Request path | Request form, Personalize form, every error message, private order page, status sentences, emails; request remembers its language | Read the deposit and consent sentences carefully: they are promises |
| L4 The rest | Support, About, Business Partners; Terms and Legal per D5; checkout pages when payments are built | D5 |

Each phase: DEV builds, an independent reviewer checks, the founder reads the Vietnamese
before it is switched on. Until a phase is approved its Vietnamese pages show English text,
so the switch never leads to a broken page.

## Rules that do not change

- No change to pricing, checkout logic, payments or the ledger.
- The deposit, refund and consent sentences mean the same in both languages. Where they
  differ, the English text is the one we hold to until counsel says otherwise.
- Admin pages, admin emails and logs stay English.

## Risks

- Translated promises. A looser Vietnamese sentence about deposits or refunds is still a
  promise to the customer. L3 text gets a line-by-line read by the founder.
- Half-translated pages. Mixed English and Vietnamese looks worse than English alone, so a
  page is switched on only when all of it is ready.
- Upkeep. Every new sentence now needs two versions. The type check enforces it.
- Vietnamese text runs longer than English in buttons and size tiles; phone layout is
  checked page by page.
- Caching. To Next, `/x` and `/vi/x` are one route (the proxy shows the same page for both).
  Every customer page is drawn per request today, so nothing is shared. No customer page may
  be made static or cached unless the language is part of the cache key.

## Not in this plan

- A third language, prices in đồng, shipping to Vietnam.
- Translating admin.
- Automatic translation of what customers type.

## As built: L1 (foundation, header, footer, home page)

Branch `feat/language-versions`. No migration, no new package. Nothing in checkout, pricing,
payments, the ledger, admin or the private order link changed.

### What was built

| Part | What | Where |
|---|---|---|
| Rules | The two languages, address rules, the proxy's decisions, the safe part of a query string, the browser-language test. Pure functions | `src/i18n/locale.ts` |
| Sentences | English and Vietnamese with the same keys; a missing Vietnamese key fails the type check | `src/i18n/en.ts`, `src/i18n/vi.ts`, `src/i18n/dictionaries.ts` |
| Reading the language | `getLocale()` and `getLocaleDictionary()` for server pages; `useLocale()`, `useDictionary()`, `useLocalePath()` for client components | `src/i18n/server.ts`, `src/i18n/LocaleProvider.tsx` |
| Links | A link component that keeps the visitor's language. Every customer page imports it in place of `next/link`, translated or not | `src/i18n/Link.tsx` |
| Addresses | `/vi` and `/vi/...` show the English route with the request marked Vietnamese. The mark is a request header the proxy always writes itself; a copy sent by a browser is replaced, and a request carrying one is always handled by the proxy, prefetch or not | `src/proxy.ts`, `src/lib/security/headers.ts` |
| No second address | `/vi` in front of admin, `/api`, `/_next` or `/catalog-image` answers 404. `/vi/r/...` redirects to `/r/...` | `decideProxy` in `src/i18n/locale.ts` |
| Paused pages | Every redirect in `next.config.ts` (for example `/artists`) also exists under `/vi` and stays in `/vi` | `next.config.ts` |
| Remembered choice | Cookie `thibut_locale` ("en" or "vi", one year, SameSite=Lax, readable by the page). Set by pressing the globe, by arriving on a `/vi` address, or by closing the suggestion line. It never redirects | `src/proxy.ts`, `LanguageSwitch.tsx` |
| One-time line | Above the header on English customer pages when the browser prefers Vietnamese and nothing is stored. Drawn by the server, so nothing moves on load. Showing it sets `thibut_locale_hint`, so it is offered once | `LanguageSuggestion.tsx` |
| Globe | Globe icon and the other language's name, in the desktop header and the phone menu. A plain link to the same page in the other language (works without JavaScript); it carries `lang`, `hreflang` and a spoken name in the target language; 44 px tall. With JavaScript the query string is carried over, except keys that could hold a secret | `LanguageSwitch.tsx` |
| `<html lang>` | Follows the language | `src/app/layout.tsx`, `src/app/global-error.tsx` |
| Fonts | Inter now includes Vietnamese letters. On Vietnamese pages the tightest line heights get more room for stacked tone marks | `src/fonts/index.ts`, `src/app/globals.css` |
| Translated | Header, phone menu, footer, home page (with its design cards and the "concept render" label), page-not-found, both error pages, the home page's title and description | see `docs/LANGUAGE_VERSIONS_L1_TEXT.md` |
| Search engines | The home page names its twin (`canonical`, `hreflang` en / vi / x-default). The sitemap lists `/vi` and no other Vietnamese page | `src/app/page.tsx`, `src/app/sitemap.ts` |

Changing language is a full page load on purpose: the header and `<html lang>` are drawn once
per load. All other links stay inside the visitor's language.

### Fixes after review (`docs/LANGUAGE_VERSIONS_L1_REVIEW.md`)

Where this table and the rows above disagree, this table is the current state.

| Finding | What changed |
|---|---|
| LV-M1 | Under `/vi`, a path written with a percent sign or a backslash answers 404 and is never decoded or rewritten (`/vi/%61dm/admin`, `/vi/%2561dm`, `/vi/%2fadm`, `/vi/adm%2fadmin`). The area test ignores letter case (`/vi/ADM/...`, `/vi/Api/...` answer 404). No customer address needs encoding: collection, category and design addresses are a to z, 0 to 9 and "-" only, so the strict rule costs nothing. An English address is passed on exactly as before. |
| LV-M2 | No globe and no suggestion line on admin pages, the private order link or any other area with one address. Nothing there can set the language cookie. |
| LV-L1 | `/vi/robots.txt`, `/vi/sitemap.xml`, `/vi/favicon.ico` and any file under `/vi` (pictures, fonts, `.txt`, `.xml`, `.json`, `.js`, `.css`) answer 404. Files under the private link are still redirected to their one address. |
| LV-L2 | Left as it is: the 404 and the redirect answered by the proxy carry no page, so no Content-Security-Policy; the headers set in `next.config.ts` still apply. `/vi/adm/...` shows the browser's blank "not found", not the shop's page. |
| LV-L3 | The home page sets its own shared-link card: Vietnamese title, description, `/vi` address and `vi_VN` on `/vi`; `en_US` on `/`; each names the other. |
| LV-L4 | Tests for all of the above, through the real proxy. The matcher list is also compiled with Next's own matcher code and asked: an English prefetch is skipped, a Vietnamese one is handled, a forged language mark is always handled. |
| LV-L5 | The suggestion line is a named region ("Ngôn ngữ"); closing it moves the keyboard to the first link of the header. The globe no longer repeats its name in a tooltip. |
| LV-L6 | `en.language.dismiss` is commented (the line always speaks Vietnamese). "vi" is a reserved word for category addresses. |
| Q2 | After a form sent from a Vietnamese page, the browser lands on the English "received" address without a full page load, so the header is still Vietnamese. The globe now offers the other language than the one on screen (it used to read the address, and offered "Tiếng Việt" beside a Vietnamese header). Pressing it loads the same address in English. Proper fix, L3: the form's redirect keeps `/vi`, which needs the one-time receipt to be valid on both addresses. |
| Q3 | A caching rule added under Risks. |
| Q4 | Wording: `footer.rights`, `home.step2Body`, `home.step3Body` changed; the English `globalError.body` now says "home page". Listed for the founder in `docs/LANGUAGE_VERSIONS_L1_TEXT.md`. |

Q2 was decided by reading the code, not seen in a browser: sending the form needs storage.

### What is not built, or is still English

- Collection, category and design names come from the database and are English on Vietnamese
  pages, including in the header, the footer and the home page (L2).
- Every other customer page shows English text under `/vi`, with links that stay in `/vi`.
  On those pages `<html lang>` says Vietnamese while the text is English, until the page is
  translated. Their `canonical` already points to the English address where the page sets one.
- These leave `/vi` (the page still works, in English):
  - sending the custom request form or the Personalize form: the "received" page opens at
    its English address. Its one-time receipt is tied to that address, so this needs care
    and is left to L3;
  - a category whose address was changed in admin (the redirect to the new address);
  - checkout's return addresses from the payment page (L4, with payments);
  - the private order link `/r/...`, which has one address by design (its language will come
    from the request in L3).
- Server actions (cart, forms) work the same under `/vi`: the browser posts to the address it
  is on and the proxy passes it to the same route. Their own redirects are the ones listed above.
- The old Studio pages (`/create`, `/studio`, `/gallery`) are paused and were not touched.
- The root layout's default title, description and `canonical: "/"` are unchanged. Pages that
  set none of their own inherit them in both languages; that was so before this work.

### Checked, and not checked

Checked in the founder's dev server (built-in browser): `/`, `/vi`, `/vi/personal`, a design
page under `/vi`, `/vi/how-it-works`, `/vi/cart`, a missing page under `/vi`, the globe on a
desktop and a phone width, the phone menu, the remembered cookie, the suggestion line (by
request header), `/vi` in front of admin and API (404), `/vi/r/...` and `/vi/artists`
(redirect), a forged language header (ignored, also on a prefetch).

Not checked: a production build and Vercel; the site with JavaScript turned off; a real
browser set to Vietnamese; a screen reader; the error pages in Vietnamese (they need a real
failure); the font download for Vietnamese letters on a first production load.

### Hand tests for the founder

1. Open the home page. Press the globe ("Tiếng Việt"). The address becomes `/vi` and the
   header, home page and footer are Vietnamese. Read them against
   `docs/LANGUAGE_VERSIONS_L1_TEXT.md` and note corrections.
2. On `/vi`, open a collection, then a design. The address keeps `/vi`; the page text is
   still English (expected until L2).
3. On that design page press the globe ("English"). The same design opens in English.
4. On a phone (or a narrow window) open the menu: the globe is at the bottom.
5. Set your browser's first language to Vietnamese, open the site in a private window: one
   line "Xem trang này bằng tiếng Việt" shows above the header. Open another page: it is gone.
6. Open `/vi/adm/admin`: "not found". Sign in at the usual admin address: admin is English.
7. On `/vi`, add a design to the cart: the cart opens at `/vi/cart`.
