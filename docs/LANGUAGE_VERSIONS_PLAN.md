# Plan: English and Vietnamese versions of the shop

Date: 30 Nov 2026. Status: plan, nothing built. Founder's request: "plan on 2 versions,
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

## Not in this plan

- A third language, prices in đồng, shipping to Vietnam.
- Translating admin.
- Automatic translation of what customers type.
