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
| Text in the database | Category names and taglines, design titles and descriptions, product and size names get an optional Vietnamese field, edited in admin beside the English one. Empty means the English text is shown. One migration (0011). As built (L2): the Vietnamese text is in one table of its own, `CatalogTextVi`, not in new columns, and size names are fixed words in the dictionaries. See "As built: L2". |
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

## As built: L2 (the shopping pages, and Vietnamese text for the catalog)

Branch `feat/language-versions`. One migration (0011), no new package. Nothing in checkout,
pricing, payments, the ledger, the custom request form or the private order link changed.
The founder had looked at the preview and said "Vietnamese version is not fully translated";
after this phase the whole path from the home page to the cart reads in Vietnamese under `/vi`.

This section describes the code after the review fixes (`docs/LANGUAGE_VERSIONS_L2_REVIEW.md`);
the table "Fixes after review" below says what changed.

### What the founder does, in order

1. `npx prisma migrate deploy` (applies migration 0011: one new table).
2. `npx prisma generate`
3. `node --env-file=.env.local --import ./scripts/test-loader.mjs scripts/fill-vietnamese-text.ts`
   This is a dry run: it prints the database host and name, lists what it would store, and
   writes nothing. Read the list.
4. The same line with ` --apply` at the end. It stores exactly that list.
5. Restart `npm run dev` (or push; Vercel builds the preview).

Steps 3 and 4 are optional: the shop already shows the same wording built in. Storing it
makes it appear in the admin fields, where it can be corrected.

Migration 0011 was changed once after it was first written (columns added, one removed, see
"Fixes after review"). That is safe only because **it has not been applied to any database**:
it was written and changed inside one piece of work, before the founder ran step 1. If it was
applied somewhere after all, `migrate deploy` will say the migration was modified; tell
Claude, and do not use `migrate reset` on a database that holds real orders.

### Migration order: 0011 first

**Apply migration 0011 before this code runs.** It adds one table, `CatalogTextVi`, and
changes nothing else.

If the code does go live first, the shop still works, in both languages:

- No existing query was changed to read anything new. The Vietnamese text is in a table of
  its own, read apart from each page's own query, only on Vietnamese pages. A missing table
  gives "no stored text", one log line, and no further tries for a minute.
- Without the table, Vietnamese pages show the built-in reviewed wording for the categories,
  products and designs the shop started with, and English for anything else.
- In admin, the Vietnamese fields are not shown; one sentence says they appear after the
  database update. Saving saves the English text as always, with no error.

This is why the plan's "optional Vietnamese field on each row" became a separate table. The
cart, the checkout and the design page read Design and CatalogProduct rows whole, so a new
column on those tables would have broken them on a database without the migration.

### Holding the Vietnamese back (one line)

`src/i18n/release.ts` holds the list of sections that are shown in Vietnamese:

```
export const RELEASED_VI_SECTIONS: readonly ViSection[] = ["foundation", "shopping"];
```

"foundation" is phase L1 (header, footer, home page, error pages). "shopping" is phase L2.
**To hold the shopping pages back until the text has been read, remove `"shopping"` from that
line.** Their `/vi` pages then behave exactly as untranslated pages did after L1: English
text, links that stay in `/vi`, the English address as canonical, no `/vi` entry in the
sitemap, cart answers in English, and collection names in English in the header. Nothing is
deleted; putting the word back releases them.

It ships released, because the founder asked for the Vietnamese to be complete and reads it
on the preview. Decision D3 ("no Vietnamese goes live unread") still applies to the public
site: read `docs/LANGUAGE_VERSIONS_L2_TEXT.md` before this is merged to `main`, or hold the
section back with the line above.

### What was built

| Part | What | Where |
|---|---|---|
| Collection pages | Title, tagline, category chips, headings, empty state, cards | `src/app/[division]/page.tsx` |
| Category pages | Name, "we work from" line, empty state, cards. A category whose address was changed redirects to the new address in the visitor's language | `src/app/[division]/[category]/page.tsx` |
| Design page | Back link, picture names, the concept-render note, product line, sizes, Personalize and Custom Design buttons with their notes, "being updated", quotation text | `src/app/design/[slug]/page.tsx` |
| Buy Now panel | Size tiles, sides, summary line, shipping note, Buy Now (also the bar at the bottom of a phone), the Custom Design button, the note under them | `src/components/catalog/DesignPurchasePanel.tsx` |
| Verse Library | Heading, lead, the occasion over each verse, the closing section. The Vietnamese line leads in both languages; the English wording follows and is marked as English | `src/app/verse-library/page.tsx` |
| How It Works | Both ways to order with their steps, the eight stages | `src/app/how-it-works/page.tsx` |
| Custom Design page | Everything on the page before the request form, including the price table | `src/app/custom/page.tsx` |
| Cart | Empty cart, rows (design title, product name, size, sides, unit price), quantity and remove buttons, totals, checkout button | `src/app/cart/page.tsx` |
| Cart answers | When Buy Now is refused, the reason comes back in the language of the page the customer is on | `src/app/actions/cart.ts`, `src/i18n/cartErrors.ts`, `src/i18n/actionLocale.ts` |
| Titles and descriptions | Each of these pages sets its browser title and description in its own language | `generateMetadata` in each page |
| Search engines | Each translated page names its own address as canonical and both languages as alternates (with the English one as the default). The sitemap lists both addresses of every translated page; English-only pages, and a collection or category with no Vietnamese name, are listed once | `sectionAlternates` in `src/i18n/release.ts`, `src/app/sitemap.ts` |
| Size and side words | Small, Medium, Large, Extra Large, One size, Single-sided, Double-sided are translated where a customer reads them. A size is still stored by its English name; a size with any other name is shown as typed | `src/lib/catalog/sizeNames.ts` |
| Vietnamese text for rows | A category's name and description, a design's title and description, a product's name and description. Table `CatalogTextVi`: `kind` (CATEGORY, DESIGN or PRODUCT; the database refuses anything else), `rowId`, `name`, `nameFor`, `description`, `descriptionFor`, `updatedAt` | migration `0011_vietnamese_text`, `src/lib/catalog/vietnameseText.ts`, `vietnameseTextStore.ts` |
| Tied to its English | Each stored Vietnamese text is kept with the English it was written for (`nameFor`, `descriptionFor`) and is shown only while the row's English still reads like that. Rename a category in English and its old Vietnamese name stops showing until someone checks it | `currentStored` in `vietnameseText.ts` |
| Order of preference | On a Vietnamese page: the stored Vietnamese text, while still current; else the reviewed wording, while the row's English still reads exactly as that list has it; else English. On an English page: English | `localizedText` in `vietnameseText.ts` |
| Reviewed wording | Vietnamese for the 3 collections, their 27 reference categories, the 3 seeded products and the 2 seeded designs | `src/lib/catalog/vietnameseReference.ts`, listed in `docs/LANGUAGE_VERSIONS_L2_TEXT.md` |
| Where it shows | Header, footer, home page, collection, category and design pages, the Custom Design page and the cart all read names through the same rule | `inLocale` in `categoryTreeLoader.ts`, the `locale` argument of every reader in `keepsakeCatalog.ts` |
| Admin fields | "Vietnamese name (optional)" and "Vietnamese description (optional)" beside the English fields: Catalog, Categories (add form, each collection, each category); Catalog, Designs (each design); Catalog (each product). A field holds only what is stored. The built-in wording is named beside an empty field ("The Vietnamese pages show the built-in wording: …") and is never the field's value. Admin itself stays English | `src/components/admin/VietnameseFields.tsx`, the three admin pages |
| Admin saves | Checked before anything is written. A field is stored only when it was changed. An emptied field is cleared. A form that could not show the fields changes nothing. For a category the text is stored only after the version-checked save succeeded | `planVietnameseChange` in `vietnameseText.ts`, `categoryAdmin.ts`, `keepsake-admin.ts` |
| "The English changed" | When a row's English was changed after its Vietnamese was written, the admin field shows the old Vietnamese with the note "The English changed; check the Vietnamese" and a box "Keep this Vietnamese for the new English". Until it is edited or kept, the shop does not show it | `VietnameseFields.tsx`, `vietnameseFieldState` |
| Deleting | Deleting a category in admin removes its Vietnamese text. (Designs and products cannot be deleted in admin today.) | `categoryAdmin.ts`, `removeVietnameseText` |
| Fill script | Stores the reviewed wording for rows that have none, each with the English it was written for. Dry run unless `--apply`; fills empty fields only; never replaces a stored text; leaves a row alone when its English was changed | `scripts/fill-vietnamese-text.ts`, `src/lib/catalog/vietnameseFill.ts` |
| Seed | The keepsake seed fills the same way after it creates rows, and carries on with one line when the table is not there yet | `scripts/seed-keepsakes.ts` |
| Release switch | One list decides which sections are Vietnamese (see "Holding the Vietnamese back") | `src/i18n/release.ts` |

### How a server action knows the language

A button on `/vi/design/...` posts to `/vi/design/...`. The proxy rewrites that request like
any other and writes the language mark on it (and replaces any copy a browser sends), so the
action reads the same mark a page reads. The cart never takes the language from what the
browser puts in the request. Outside a request (a script, a test) the answer is English.

### Fixes after review (`docs/LANGUAGE_VERSIONS_L2_REVIEW.md`)

| Finding | What changed |
|---|---|
| L2-M1 | Admin never turns a failed read into a delete. Admin pages read the Vietnamese text with a strict read that reports failure and is never skipped. When it fails, the fields are not drawn: one sentence says why, and the form carries no Vietnamese fields. A save then leaves the stored text exactly as it is. In every save an absent field means "leave as is"; a field that still holds what it was drawn with is not written; only an emptied field, in a form that showed the stored text, clears it. Saving never deletes a row. The one-minute hold now applies only when the table is missing (Prisma codes P2021, P2022, or a database client generated before the table existed); any other failure affects that one read only. |
| L2-M2 | Stored Vietnamese text no longer outlives a change of meaning. Migration 0011 gained `nameFor` and `descriptionFor`: the English each text was written for. The shop shows a stored text only while the row's English still matches; otherwise it falls back (the reviewed wording if the English equals that list's English, else English). Admin shows "The English changed; check the Vietnamese" with the old text in the field and a box to keep it. The built-in wording is a hint beside the field, never its value, so an unrelated save cannot store it. |
| L2-L1 | The hints under the fields now say what happens: empty shows the built-in wording when there is one (it is quoted), otherwise English. |
| L2-L2 | Before migration 0011, saving in admin shows no error: the Vietnamese fields are not there, so nothing Vietnamese is written. |
| L2-L3 | Failures are logged and reported with the database's error code (never its message or address). Only a missing table is called a missing migration. Nothing is swallowed on a save; removing the text of a deleted category reports when it failed. |
| L2-L4 | The design read and the collection read are shared by the page and its title within one request (React `cache`). The category tree's Vietnamese text already was. |
| L2-L5 | The database accepts only the three kinds (CHECK on `kind`). The unused `subtitle` column is gone (designs have no subtitle). Stored text is normalised (NFC), so a letter typed as base plus marks equals the precomposed one. Deleting a category removes its Vietnamese text. |
| L2-L6 | Left as it is, mostly covered: products and designs have no version check, but a save now writes a Vietnamese field only when that field was changed in the form, so an old tab saving something else no longer wipes it. Two tabs editing the same Vietnamese field are still last-write-wins. |
| L2-L7 | The quote e-mail's subject is English in both languages and names the design by its stored English title and its address: "Quote request — Title (slug)". |
| L2-L8 | Each sitemap pair also names the English address as the default (`x-default`). A collection or category with no Vietnamese name (none stored that is current, none built in) is listed in English only. |
| Q1 | A release switch: one list of released sections (see "Holding the Vietnamese back"). Released by default. |
| Q2 | "Base price" is now "Giá khởi điểm" ("Giá gốc" reads as a price before a discount). Founder to confirm; listed in the text doc. |
| Q3, Q6 | Unchanged; kept under "Founder to decide" in the text doc. |
| Q4, Q5 | Unchanged; listed under "Founder to confirm" in the text doc. |
| Q7 | Unchanged on purpose. The two English sentences that disagree (pay first, or quote first) are at the top of the text doc, waiting for the founder's answer. |

### What is still English on these pages, and why

- A category, design or product the founder created or renamed, until its Vietnamese text is
  typed (or kept) in admin.
- The English wording of each verse, on purpose: each verse has both.
- Measurements ("4 × 6 in (10 × 15 cm)") and prices.
- The subject of the quote e-mail, on purpose (it is for the studio).
- In the cart, for a piece made in the old Studio only: the placement word ("front") and a
  colour name. Nothing in the keepsake shop creates such a row today.
- A refusal that comes from a pricing check, not from the cart's own list, is replaced on a
  Vietnamese page by "Chưa thể thêm sản phẩm vào giỏ hàng." so no English sentence shows.
- The shared-link card (Open Graph) of these pages still comes from the site's English
  default; only the home page sets its own. Titles and descriptions are translated.
- Pages these pages link to: the request form and the Personalize form (L3), checkout,
  Orders, Support, Business Partners, Terms and Legal (L4). They open under `/vi` in English.

### Tests changed on purpose

| Test | Was | Now, and why |
|---|---|---|
| `tests/personalized-templates-schema.test.ts`, "migration 0010 is additive…" | 0010 is the newest migration | 0010 follows 0009, and no other migration (earlier or later) touches the template tables. 0011 exists now; the rule the test protects is unchanged |
| same file, "the server decides the buttons…" | The design page shows `{PERSONALIZE_BUTTON}` and the other constants | The page shows `{d.personalizeButton}` etc., and the English dictionary must equal each constant in `customer-text.ts` word for word. The cart's refusal goes through `say(…)` |
| same file, "every new customer sentence lives in customer-text.ts" | The design page imports four constants | The design page reads the same four through the dictionaries, each held equal to its constant, each with a Vietnamese wording |
| `tests/custom-orders-workflow-schema.test.ts`, CO-M6 | The Custom Design page imports `customer-text.ts` | The page reads its steps from the dictionaries; the English Quote and Review steps must equal the constants |
| `tests/in-house-only-sales.test.ts` | Buy Now answers `error: ITEM_NOT_AVAILABLE_TO_ADD_MESSAGE` | The same constant, given through `say(…)` in Buy Now and as it is in the Studio action |
| `tests/language-versions.test.ts`, sitemap | Exactly one `/vi` entry | The home pair is listed through the helper that lists every released, translated pair |

New: `tests/language-versions-l2.test.ts` (25 tests), including: a failed read then a save
keeps the stored text; an absent field keeps it; an English rename stops the stored
Vietnamese being shown; both settings of the release switch; the clean-up on delete.

### Checked, and not checked

Checked: type check; lint as CI runs it (`eslint --max-warnings=0 src tests e2e`); the full
test suite (the only failures are the nine that need Linux builds of sharp, resvg and the
database client, as before); the cart action still loads and answers under the stubs the
checkout tests use; the shop's read fails soft with a database client that has no such table.

**Nothing was seen in a browser.** The founder's dev server was not running, so no page of
this phase has been looked at in either language. Not checked either: a production build;
migration 0011 against a real database (including its CHECK); the fill script against a real
database; the admin fields and the "English changed" note on a real page; how the longer
Vietnamese words fit the size tiles and buttons on a phone.

### Hand tests for the founder

1. Do the five steps under "What the founder does, in order".
2. Open `/vi`. The three collections in the header read Cá nhân, Doanh nghiệp, Không gian
   sống. Open one: the page, its category chips and its design cards are Vietnamese.
3. Open a design under `/vi`. Read the page against `docs/LANGUAGE_VERSIONS_L2_TEXT.md`.
   The sizes read Nhỏ, Vừa, Lớn, Rất lớn with the same measurements and prices as in English.
4. On a phone width, scroll the design page: the bar at the bottom says "Mua ngay".
5. Press "Mua ngay". The cart opens at `/vi/cart` in Vietnamese, with the same price.
6. Open `/vi/verse-library`, `/vi/how-it-works` and `/vi/custom` and read them.
7. Press the globe on each of those pages: the same page opens in English, unchanged.
8. In admin, Catalog, Categories: each row has "Vietnamese name (optional)". Type a name,
   save, and reload the `/vi` page: the new name shows. Empty it and save: the built-in name
   (or English) shows again.
9. Rename that category in English and save without touching the Vietnamese field. The
   `/vi` page no longer shows the Vietnamese name you typed. Back in admin the field shows it
   with "The English changed; check the Vietnamese". Tick the box and save: it shows again.
10. In admin, Catalog, Designs: give a design a Vietnamese title; check its `/vi` page and
    its card.
11. Change any other setting of a product (its status) and save: its Vietnamese text is
    unchanged.

## As built: Batch A (the information pages)

The founder saw `/vi/support` in English and asked for an audit and a list to work from. The
list is `docs/LANGUAGE_VERSIONS_CHECKLIST.md`; it replaces the plan's phases L3 and L4 as the
order of work (Batch B is the request path, Batch C the rest). Batch A is built from it.
Nothing was looked at in a browser: the dev server was not running.

### What was built

| Part | What | Where |
|---|---|---|
| Section | A third release section, `info`, released by default. Removing the word from `RELEASED_VI_SECTIONS` puts these pages back to English under `/vi` | `src/i18n/release.ts` |
| Sentences | Nine new dictionary sections, 198 sentences in each language | `src/i18n/en.ts`, `src/i18n/vi.ts` (`site`, `thumb`, `support`, `about`, `partners`, `orders`, `checkout`, `checkoutResult`, `legalPages`) |
| Support, About, Business Partners | Every sentence from the dictionaries; title, description, canonical and hreflang in the page's language | `src/app/support`, `src/app/about`, `src/app/business-partners` |
| Orders | On-screen words, the date ("vi-VN" on a Vietnamese page) and the order and shipment states by the database's codes | `src/app/orders/page.tsx`, `src/i18n/checkoutText.ts` |
| Checkout | On-screen words; Buy Now rows show the Vietnamese design and product names, size name and sides. The loader's English refusals are turned into Vietnamese by an exact lookup, as the cart's are | `src/app/checkout/*`, `src/i18n/checkoutText.ts` |
| Checkout result | All five states. A sentence with a bold order number is filled by `fillRich`, so each language keeps its own word order | `src/app/checkout/success/page.tsx`, `src/i18n/rich.tsx` |
| Site defaults | The default title, description, shared-link card and the organisation description follow the language and describe the keepsake shop. The default canonical `/` is gone: a page with no canonical of its own no longer claims to be the home page | `src/app/layout.tsx` |
| Terms, Legal | Stay English (D5). On a Vietnamese page: a Vietnamese browser title, one note that the English text applies, and the body marked `lang="en"`. Canonical is the English address; no `/vi` sitemap entry | `src/app/terms`, `src/app/legal` |
| Sitemap | `/business-partners` and `/support` at both addresses. About is not listed (nothing links to it) | `src/app/sitemap.ts` |

### What did not change

- What is charged, the Stripe call, the ledger, and what an order or cart row stores. The
  checkout loader gained one display-only field (`catalogRefs`: the ids of a Buy Now row's
  design and product) so the page can look up their Vietnamese names; nothing else reads it.
- The request the Pay button sends.
- Who may see an order on the result page.

### Still English on these pages, and why

- Item titles on `/orders` and `/checkout/success`: they are the titles the order stored.
- The exact sentence under the Pay button when the payment route refuses: the route has no
  `/vi` address and answers in English. A Vietnamese page says the reason in Vietnamese,
  chosen from the route's answer (see "Fixes after review"); a rarer reason reads as the
  general sentence (checklist row 32).
- A pricing check's own sentence on the "Item Unavailable" page: the Vietnamese page shows
  the standing sentence for that title.
- Old Studio rows: placement words, colour names, the licence card and licence codes.
- The body of Terms and Legal, on purpose.
- A buyer returning from Stripe lands on an English address, after paying and after
  cancelling (checklist row 35).

### English that was changed

About was rewritten for the keepsake shop; the site defaults, the Orders heading and empty
state, and three sentences on the result page were corrected. Each is listed for the founder
in `docs/LANGUAGE_VERSIONS_A_TEXT.md`.

### Tests

`tests/language-versions-a.test.ts` (14 tests after the review): keys, list lengths and marks
match and no English is left in the Vietnamese; Support's facts are in both languages; About
promises nothing new; the checkout lookup matches the loader both ways; the Pay button's
sentence for every status; every order state code has wording; dates; shared-link cards; the
release switch; and the guard described under A-M3 below. The guard cannot find a single
quoted word, a sentence built from pieces at run time, or text that arrives from another file
or the database.

Changed on purpose: `tests/language-versions-l2.test.ts` (the release lists now include
`info`; the sitemap list gains the two pages and no page is "English only" by name) and
`tests/language-versions.test.ts` (Business Partners is listed at both addresses).

### Hand tests for the founder

1. Open `/vi/support`: every sentence is Vietnamese; the globe leads to `/support`.
2. Open `/vi/about` and `/vi/business-partners`: Vietnamese; the email button still opens a
   message with the English subject "Business Partner Enquiry".
3. Open `/vi/orders` with no orders: the empty state is Vietnamese.
4. Put a design in the cart from `/vi`, go to checkout: heading, row, badges, summary and the
   note under the total are Vietnamese; prices are unchanged.
5. Open `/vi/checkout` with an empty cart: "Giỏ hàng của quý khách đang trống".
6. Open `/vi/terms`: the Vietnamese note at the top, the rest English.
7. Share `/vi/support` in a chat app: the card shows the Support page's own Vietnamese title
   and description and links to `/vi/support`. (A chat app keeps an old card for a while;
   use a link it has not seen.) Share `/vi/terms`: the card is English.
8. While payments are not set up, press Pay on `/vi/checkout`: "Thanh toán trực tuyến chưa
   mở..." with the support address, not "try again".

### Fixes after review (`docs/LANGUAGE_VERSIONS_A_REVIEW.md`)

Verdict: approve with fixes; the money and order path was confirmed unchanged. The payment
route, `CheckoutService`, pricing and everything stored are untouched by the fixes too.

| Finding | What changed |
|---|---|
| A-M1 | On a Vietnamese page the Pay button says why, chosen by `payRefusalText` (`src/i18n/checkoutText.ts`) from the route's answer: the route's two fixed "cannot be bought" sentences by exact match (item not available; design now Personalized, with the way forward), then the status: 429 "wait a moment", 503 "online payment is not open yet" with the support address and no "try again", and the general sentence for the rest. An English page is unchanged. |
| A-M2, A-L7 | The default shared-link card names no address and is English. Every translated page sets its own card through `pageCard` / `sectionCard` (address, title, description, language, twin). Terms and Legal carry an English card. Closes checklist row 33. |
| A-M3 | The guard reads files with the TypeScript parser (`tests/written-english.ts`): text between tags (beside expressions, with punctuation or entities, one word or more), `aria-label` / `title` / `alt` / `placeholder` of any length, and quoted wording in any kind of quotes. It ignores comments, `console.*`, class lists, import paths and object keys, and has a four-entry allow-list. It now covers the 33 files the checklist marks Done. The test's title says what it can see. The unused English menu default in `HeaderNavClient.tsx` was removed (the menu is always passed in). |
| A-M4 | Support asks for the request number and the e-mail address used, never the order link, and says to keep the link private. Founder to confirm. |
| A-M5 | The lookup test reads every refusal out of the loader and requires each title to be worded or named as one of the paused Studio's three; a message that is not a fixed sentence is allowed only under "Item Unavailable" and "Pricing Unavailable". |
| A-L1 | Left. A pricing check's own sentence reads as the title's standing message on a Vietnamese page; the test above keeps the case visible and row 32 says so. |
| A-L2 | The general "cannot check out" sentence no longer sends anyone to a cart: "try again later, or reach us through the Support page". |
| A-L3 | An order's date is formatted in one place (`orderDateText`): the business's time zone (America/Chicago) for everyone, "1 tháng 12, 2026" in Vietnamese. Time zone: founder to confirm. |
| A-L4 | FULFILLED is "Đã hoàn tất", PARTIALLY_FULFILLED "Đã hoàn tất một phần", COMPLETED "Hoàn thành"; only DELIVERED says "delivered". |
| A-L5 | A state code is looked up among the wording's own entries only. |
| A-L6 | The thumbnail's spoken label follows the foundation section, which is released whenever the cart or checkout is. |
| A-L8 | "Thi Bút" is drawn with `lang="vi"` in the two About sentences that name it. |
| A-L9 | "Each Personalized or Custom order has a private link", in both languages, on Support and the Orders empty state. |
| A-L10 | Left; checklist row 35 now names the cancel address too. |
| A-L11 | The organisation data points at `thibut-logo.png`, a file that exists. |
| About | Softened to what the site already promises elsewhere (made to order; cast by hand; personalized and custom pieces made only after approval). The sentences changed are listed in `docs/LANGUAGE_VERSIONS_A_TEXT.md`. "Resin" is in the site title, the About lead and the descriptions. |
| Register | "Quý khách" on Support, Orders, checkout and Business Partners; "bạn" on About, home and browsing pages; no "quý vị" (a test checks). |
| Checklist | Added `/api/download` answers (row 36), the order date's time zone, the unreachable Hero / creator / gallery components; rows 17, 32, 33 and 35 corrected. |


## As built: Batch B (the request path)

Rows 21 to 30 of `docs/LANGUAGE_VERSIONS_CHECKLIST.md`: the custom request form, the
Personalize form, their "received" pages, every refusal and upload message, the customer's
private order page, the sentences about deposits, refunds and approval, the emails to the
customer, and the request remembering its language. Nothing was looked at in a browser (the
dev server was not running) and no production build was run.

**It is built and held back.** The section is `request` in `src/i18n/release.ts`. It is not
in `RELEASED_VI_SECTIONS`, because these are promises the founder must read first
(`docs/LANGUAGE_VERSIONS_B_TEXT.md`). While it is held:

- the forms, the "received" pages, the private page and the emails read in English exactly
  as before, on `/vi` addresses too (English text, links staying in `/vi`, the English
  address as canonical);
- two things are live anyway, because they are not wording: a request records which wording
  its customer was shown and ticked (English, while held), and a form sent from `/vi` lands
  on the `/vi` "received" page.

**To release:** add `"request"` to `RELEASED_VI_SECTIONS` in `src/i18n/release.ts`. That is
the whole change. A request sent before the release was shown English wording, so it is an
English request and stays one: releasing switches no existing request to Vietnamese (see
"Fixes after review", B-M2). The "Before release" list at the end of this section comes
first.

### What the founder does, in order

1. `node --env-file=.env.local node_modules/prisma/build/index.js migrate deploy` (applies
   0012; it adds one table and changes nothing else).
2. `npx prisma generate`
3. `rm -rf .next`, then restart `npm run dev`.
4. Read `docs/LANGUAGE_VERSIONS_B_TEXT.md`, the first table line by line, and correct it.
5. When the wording is right: add `"request"` to the released list, and check the hand tests.

The same three commands are needed against the preview's database if it is a different one.

### Migration 0012, and a database that does not have it yet

`0012_request_locale` creates one table, `DesignRequestLocale` (`requestId`, `locale`,
`createdAt`), with a foreign key to the request that deletes with it. No existing table is
altered and no row is changed.

**The code is safe on a database without it.** It is a table of its own, not a column on
`DesignRequest`, for the reason 0011 was: the custom-order pages, actions and admin read
`DesignRequest` rows whole, and a new column would break every one of them until the
migration ran. (The directive asked for a column; this is the deviation, and the reason.)
Only three small functions touch the table (`src/lib/custom-orders/request-locale-store.ts`),
each on its own, outside any transaction, after the request is safely written, and none of
them throws: without the table, or with a database client generated before it, a request has
no remembered language, which reads as English. One log line says so, at most once a minute.
Nothing else about a request changes.

### What is stored about language and consent

(Rewritten after the review: B-M2 and B-M3.)

**The rule.** A request's customer language is the language of the wording the customer was
actually shown and ticked. Never the address alone.

| Fact | Where | Value |
|---|---|---|
| The request's language (the wording ticked) | `DesignRequestLocale.locale` (0012) | `en` or `vi`. The private page and the emails follow it once released. No row: the "submitted" event below is read instead, and the row is written back; neither: English |
| The address the form was sent from | the "submitted" event's detail, `formAddressLocale` | `en` or `vi`. A fact about the address; nothing follows from it |
| The language of the wording ticked | same event, `consentLocale` | `en` or `vi` |
| Which wording exactly | same event, `consentText` | `<language>@<date>#<fingerprint>`, for example `vi@2026-12-01#f691da0fe540ec49` |
| How the server knew | same event, `consentBasis` | `form`: the form said which wording it carried and the server agreed. `server`: the form said nothing and English was the only wording the server could have drawn |

The events are `REQUEST_SUBMITTED` and `PERSONALIZED_SUBMITTED`. The event is written inside
the request's own write and needs no migration, so the record exists on a database without
0012 too. "Language on the piece" (`DesignRequest.language`) is a different thing and is
unchanged.

**How the server knows what was shown.** When the server draws a form it writes two hidden
fields into it: the language of the wording (`shownLocale`) and that wording's version
(`consentVersion`). On sending, the action checks them against what the server would draw
now for that address (`decideConsent` in `src/lib/custom-orders/consent-text.ts`):

| The form says | The server draws now | Result |
|---|---|---|
| English, current English version | English or Vietnamese | Recorded as English (`form`). This covers an English address, a `/vi` address while held, and a `/vi` page opened before the release and sent after it |
| Vietnamese, current Vietnamese version | Vietnamese | Recorded as Vietnamese (`form`) |
| Vietnamese | English (held, or an English address) | Refused |
| A version that is not the current one, a value that is not a language, or one field without the other | either | Refused |
| Nothing (both fields absent) | English | Recorded as English (`server`) |
| Nothing | Vietnamese | Refused |

Refused means: nothing is stored, what the customer typed is kept in the form, and the form
says "This page has changed since you opened it. Please reload the page and send again."
(followed by the Vietnamese sentence when the address is a `/vi` one). The record is never
a guess.

**The version.** `consentText` carries a fingerprint: the first 16 hex digits of the SHA-256
of every consent, deposit, terms and payment sentence the two forms can show in that
language (`consentSentences`), with the date the fingerprint was written down beside it for
a person reading the record. The recorded fingerprint is a constant in the code
(`CONSENT_TEXT_RECORD`). `tests/language-versions-b3.test.ts` recomputes it from the
sentences and fails when a sentence changed and the constant did not, so a version never
describes two wordings. To read what a version said, open the repository at the commit that
recorded it.

**What the record proves, and what it does not.**

- It proves that the server drew a form whose consent wording was the named language and
  version, that this same form was sent back, and that the server would still have drawn
  that wording at that moment for that address. The three tick boxes are `required` and
  the server refuses a form without them, as before.
- It names the wording by fingerprint. It does not store the sentences themselves with the
  request. The sentences are recoverable only from the repository history.
- The fingerprint covers the wording, with stand-ins for the deposit percentage and the
  amount. The percentage in force is on the request already (`terms`, review PT-M5), and the
  Personalized event records the price and the deposit.
- It does not prove the customer read anything, nor what their screen showed: a browser
  extension that translates the page, for example, is invisible to the server.
- The hidden fields come from the browser, so a person could change them by hand. They can
  only choose between wordings the server would really have drawn for that address, and
  only the current version of each; anything else is refused. A hand-made value therefore
  cannot produce a record of a wording that did not exist, but the record cannot tell a
  customer who read the Vietnamese form from one who edited the field to say so.
- It is not signed and carries no timestamp of its own beyond the event's `createdAt` and
  the request's `consentAt`.
- The Terms page behind the consent link is not part of the fingerprint. It is in English
  only; a Vietnamese form now says so beside the tick box.

Whether this is enough is counsel's question 4 in `docs/LANGUAGE_VERSIONS_B_TEXT.md`.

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

## As built: L2 (the shopping pages, and Vietnamese text for the catalog)

Branch `feat/language-versions`. One migration (0011), no new package. Nothing in checkout,
pricing, payments, the ledger, the custom request form or the private order link changed.
The founder had looked at the preview and said "Vietnamese version is not fully translated";
after this phase the whole path from the home page to the cart reads in Vietnamese under `/vi`.

This section describes the code after the review fixes (`docs/LANGUAGE_VERSIONS_L2_REVIEW.md`);
the table "Fixes after review" below says what changed.

### What the founder does, in order

1. `npx prisma migrate deploy` (applies migration 0011: one new table).
2. `npx prisma generate`
3. `node --env-file=.env.local --import ./scripts/test-loader.mjs scripts/fill-vietnamese-text.ts`
   This is a dry run: it prints the database host and name, lists what it would store, and
   writes nothing. Read the list.
4. The same line with ` --apply` at the end. It stores exactly that list.
5. Restart `npm run dev` (or push; Vercel builds the preview).

Steps 3 and 4 are optional: the shop already shows the same wording built in. Storing it
makes it appear in the admin fields, where it can be corrected.

Migration 0011 was changed once after it was first written (columns added, one removed, see
"Fixes after review"). That is safe only because **it has not been applied to any database**:
it was written and changed inside one piece of work, before the founder ran step 1. If it was
applied somewhere after all, `migrate deploy` will say the migration was modified; tell
Claude, and do not use `migrate reset` on a database that holds real orders.

### Migration order: 0011 first

**Apply migration 0011 before this code runs.** It adds one table, `CatalogTextVi`, and
changes nothing else.

If the code does go live first, the shop still works, in both languages:

- No existing query was changed to read anything new. The Vietnamese text is in a table of
  its own, read apart from each page's own query, only on Vietnamese pages. A missing table
  gives "no stored text", one log line, and no further tries for a minute.
- Without the table, Vietnamese pages show the built-in reviewed wording for the categories,
  products and designs the shop started with, and English for anything else.
- In admin, the Vietnamese fields are not shown; one sentence says they appear after the
  database update. Saving saves the English text as always, with no error.

This is why the plan's "optional Vietnamese field on each row" became a separate table. The
cart, the checkout and the design page read Design and CatalogProduct rows whole, so a new
column on those tables would have broken them on a database without the migration.

### Holding the Vietnamese back (one line)

`src/i18n/release.ts` holds the list of sections that are shown in Vietnamese:

```
export const RELEASED_VI_SECTIONS: readonly ViSection[] = ["foundation", "shopping"];
```

"foundation" is phase L1 (header, footer, home page, error pages). "shopping" is phase L2.
**To hold the shopping pages back until the text has been read, remove `"shopping"` from that
line.** Their `/vi` pages then behave exactly as untranslated pages did after L1: English
text, links that stay in `/vi`, the English address as canonical, no `/vi` entry in the
sitemap, cart answers in English, and collection names in English in the header. Nothing is
deleted; putting the word back releases them.

It ships released, because the founder asked for the Vietnamese to be complete and reads it
on the preview. Decision D3 ("no Vietnamese goes live unread") still applies to the public
site: read `docs/LANGUAGE_VERSIONS_L2_TEXT.md` before this is merged to `main`, or hold the
section back with the line above.

### What was built

| Part | What | Where |
|---|---|---|
| Collection pages | Title, tagline, category chips, headings, empty state, cards | `src/app/[division]/page.tsx` |
| Category pages | Name, "we work from" line, empty state, cards. A category whose address was changed redirects to the new address in the visitor's language | `src/app/[division]/[category]/page.tsx` |
| Design page | Back link, picture names, the concept-render note, product line, sizes, Personalize and Custom Design buttons with their notes, "being updated", quotation text | `src/app/design/[slug]/page.tsx` |
| Buy Now panel | Size tiles, sides, summary line, shipping note, Buy Now (also the bar at the bottom of a phone), the Custom Design button, the note under them | `src/components/catalog/DesignPurchasePanel.tsx` |
| Verse Library | Heading, lead, the occasion over each verse, the closing section. The Vietnamese line leads in both languages; the English wording follows and is marked as English | `src/app/verse-library/page.tsx` |
| How It Works | Both ways to order with their steps, the eight stages | `src/app/how-it-works/page.tsx` |
| Custom Design page | Everything on the page before the request form, including the price table | `src/app/custom/page.tsx` |
| Cart | Empty cart, rows (design title, product name, size, sides, unit price), quantity and remove buttons, totals, checkout button | `src/app/cart/page.tsx` |
| Cart answers | When Buy Now is refused, the reason comes back in the language of the page the customer is on | `src/app/actions/cart.ts`, `src/i18n/cartErrors.ts`, `src/i18n/actionLocale.ts` |
| Titles and descriptions | Each of these pages sets its browser title and description in its own language | `generateMetadata` in each page |
| Search engines | Each translated page names its own address as canonical and both languages as alternates (with the English one as the default). The sitemap lists both addresses of every translated page; English-only pages, and a collection or category with no Vietnamese name, are listed once | `sectionAlternates` in `src/i18n/release.ts`, `src/app/sitemap.ts` |
| Size and side words | Small, Medium, Large, Extra Large, One size, Single-sided, Double-sided are translated where a customer reads them. A size is still stored by its English name; a size with any other name is shown as typed | `src/lib/catalog/sizeNames.ts` |
| Vietnamese text for rows | A category's name and description, a design's title and description, a product's name and description. Table `CatalogTextVi`: `kind` (CATEGORY, DESIGN or PRODUCT; the database refuses anything else), `rowId`, `name`, `nameFor`, `description`, `descriptionFor`, `updatedAt` | migration `0011_vietnamese_text`, `src/lib/catalog/vietnameseText.ts`, `vietnameseTextStore.ts` |
| Tied to its English | Each stored Vietnamese text is kept with the English it was written for (`nameFor`, `descriptionFor`) and is shown only while the row's English still reads like that. Rename a category in English and its old Vietnamese name stops showing until someone checks it | `currentStored` in `vietnameseText.ts` |
| Order of preference | On a Vietnamese page: the stored Vietnamese text, while still current; else the reviewed wording, while the row's English still reads exactly as that list has it; else English. On an English page: English | `localizedText` in `vietnameseText.ts` |
| Reviewed wording | Vietnamese for the 3 collections, their 27 reference categories, the 3 seeded products and the 2 seeded designs | `src/lib/catalog/vietnameseReference.ts`, listed in `docs/LANGUAGE_VERSIONS_L2_TEXT.md` |
| Where it shows | Header, footer, home page, collection, category and design pages, the Custom Design page and the cart all read names through the same rule | `inLocale` in `categoryTreeLoader.ts`, the `locale` argument of every reader in `keepsakeCatalog.ts` |
| Admin fields | "Vietnamese name (optional)" and "Vietnamese description (optional)" beside the English fields: Catalog, Categories (add form, each collection, each category); Catalog, Designs (each design); Catalog (each product). A field holds only what is stored. The built-in wording is named beside an empty field ("The Vietnamese pages show the built-in wording: …") and is never the field's value. Admin itself stays English | `src/components/admin/VietnameseFields.tsx`, the three admin pages |
| Admin saves | Checked before anything is written. A field is stored only when it was changed. An emptied field is cleared. A form that could not show the fields changes nothing. For a category the text is stored only after the version-checked save succeeded | `planVietnameseChange` in `vietnameseText.ts`, `categoryAdmin.ts`, `keepsake-admin.ts` |
| "The English changed" | When a row's English was changed after its Vietnamese was written, the admin field shows the old Vietnamese with the note "The English changed; check the Vietnamese" and a box "Keep this Vietnamese for the new English". Until it is edited or kept, the shop does not show it | `VietnameseFields.tsx`, `vietnameseFieldState` |
| Deleting | Deleting a category in admin removes its Vietnamese text. (Designs and products cannot be deleted in admin today.) | `categoryAdmin.ts`, `removeVietnameseText` |
| Fill script | Stores the reviewed wording for rows that have none, each with the English it was written for. Dry run unless `--apply`; fills empty fields only; never replaces a stored text; leaves a row alone when its English was changed | `scripts/fill-vietnamese-text.ts`, `src/lib/catalog/vietnameseFill.ts` |
| Seed | The keepsake seed fills the same way after it creates rows, and carries on with one line when the table is not there yet | `scripts/seed-keepsakes.ts` |
| Release switch | One list decides which sections are Vietnamese (see "Holding the Vietnamese back") | `src/i18n/release.ts` |

### How a server action knows the language

A button on `/vi/design/...` posts to `/vi/design/...`. The proxy rewrites that request like
any other and writes the language mark on it (and replaces any copy a browser sends), so the
action reads the same mark a page reads. The cart never takes the language from what the
browser puts in the request. Outside a request (a script, a test) the answer is English.

### Fixes after review (`docs/LANGUAGE_VERSIONS_L2_REVIEW.md`)

| Finding | What changed |
|---|---|
| L2-M1 | Admin never turns a failed read into a delete. Admin pages read the Vietnamese text with a strict read that reports failure and is never skipped. When it fails, the fields are not drawn: one sentence says why, and the form carries no Vietnamese fields. A save then leaves the stored text exactly as it is. In every save an absent field means "leave as is"; a field that still holds what it was drawn with is not written; only an emptied field, in a form that showed the stored text, clears it. Saving never deletes a row. The one-minute hold now applies only when the table is missing (Prisma codes P2021, P2022, or a database client generated before the table existed); any other failure affects that one read only. |
| L2-M2 | Stored Vietnamese text no longer outlives a change of meaning. Migration 0011 gained `nameFor` and `descriptionFor`: the English each text was written for. The shop shows a stored text only while the row's English still matches; otherwise it falls back (the reviewed wording if the English equals that list's English, else English). Admin shows "The English changed; check the Vietnamese" with the old text in the field and a box to keep it. The built-in wording is a hint beside the field, never its value, so an unrelated save cannot store it. |
| L2-L1 | The hints under the fields now say what happens: empty shows the built-in wording when there is one (it is quoted), otherwise English. |
| L2-L2 | Before migration 0011, saving in admin shows no error: the Vietnamese fields are not there, so nothing Vietnamese is written. |
| L2-L3 | Failures are logged and reported with the database's error code (never its message or address). Only a missing table is called a missing migration. Nothing is swallowed on a save; removing the text of a deleted category reports when it failed. |
| L2-L4 | The design read and the collection read are shared by the page and its title within one request (React `cache`). The category tree's Vietnamese text already was. |
| L2-L5 | The database accepts only the three kinds (CHECK on `kind`). The unused `subtitle` column is gone (designs have no subtitle). Stored text is normalised (NFC), so a letter typed as base plus marks equals the precomposed one. Deleting a category removes its Vietnamese text. |
| L2-L6 | Left as it is, mostly covered: products and designs have no version check, but a save now writes a Vietnamese field only when that field was changed in the form, so an old tab saving something else no longer wipes it. Two tabs editing the same Vietnamese field are still last-write-wins. |
| L2-L7 | The quote e-mail's subject is English in both languages and names the design by its stored English title and its address: "Quote request — Title (slug)". |
| L2-L8 | Each sitemap pair also names the English address as the default (`x-default`). A collection or category with no Vietnamese name (none stored that is current, none built in) is listed in English only. |
| Q1 | A release switch: one list of released sections (see "Holding the Vietnamese back"). Released by default. |
| Q2 | "Base price" is now "Giá khởi điểm" ("Giá gốc" reads as a price before a discount). Founder to confirm; listed in the text doc. |
| Q3, Q6 | Unchanged; kept under "Founder to decide" in the text doc. |
| Q4, Q5 | Unchanged; listed under "Founder to confirm" in the text doc. |
| Q7 | Unchanged on purpose. The two English sentences that disagree (pay first, or quote first) are at the top of the text doc, waiting for the founder's answer. |

### What is still English on these pages, and why

- A category, design or product the founder created or renamed, until its Vietnamese text is
  typed (or kept) in admin.
- The English wording of each verse, on purpose: each verse has both.
- Measurements ("4 × 6 in (10 × 15 cm)") and prices.
- The subject of the quote e-mail, on purpose (it is for the studio).
- In the cart, for a piece made in the old Studio only: the placement word ("front") and a
  colour name. Nothing in the keepsake shop creates such a row today.
- A refusal that comes from a pricing check, not from the cart's own list, is replaced on a
  Vietnamese page by "Chưa thể thêm sản phẩm vào giỏ hàng." so no English sentence shows.
- The shared-link card (Open Graph) of these pages still comes from the site's English
  default; only the home page sets its own. Titles and descriptions are translated.
- Pages these pages link to: the request form and the Personalize form (L3), checkout,
  Orders, Support, Business Partners, Terms and Legal (L4). They open under `/vi` in English.

### Tests changed on purpose

| Test | Was | Now, and why |
|---|---|---|
| `tests/personalized-templates-schema.test.ts`, "migration 0010 is additive…" | 0010 is the newest migration | 0010 follows 0009, and no other migration (earlier or later) touches the template tables. 0011 exists now; the rule the test protects is unchanged |
| same file, "the server decides the buttons…" | The design page shows `{PERSONALIZE_BUTTON}` and the other constants | The page shows `{d.personalizeButton}` etc., and the English dictionary must equal each constant in `customer-text.ts` word for word. The cart's refusal goes through `say(…)` |
| same file, "every new customer sentence lives in customer-text.ts" | The design page imports four constants | The design page reads the same four through the dictionaries, each held equal to its constant, each with a Vietnamese wording |
| `tests/custom-orders-workflow-schema.test.ts`, CO-M6 | The Custom Design page imports `customer-text.ts` | The page reads its steps from the dictionaries; the English Quote and Review steps must equal the constants |
| `tests/in-house-only-sales.test.ts` | Buy Now answers `error: ITEM_NOT_AVAILABLE_TO_ADD_MESSAGE` | The same constant, given through `say(…)` in Buy Now and as it is in the Studio action |
| `tests/language-versions.test.ts`, sitemap | Exactly one `/vi` entry | The home pair is listed through the helper that lists every released, translated pair |

New: `tests/language-versions-l2.test.ts` (25 tests), including: a failed read then a save
keeps the stored text; an absent field keeps it; an English rename stops the stored
Vietnamese being shown; both settings of the release switch; the clean-up on delete.

### Checked, and not checked

Checked: type check; lint as CI runs it (`eslint --max-warnings=0 src tests e2e`); the full
test suite (the only failures are the nine that need Linux builds of sharp, resvg and the
database client, as before); the cart action still loads and answers under the stubs the
checkout tests use; the shop's read fails soft with a database client that has no such table.

**Nothing was seen in a browser.** The founder's dev server was not running, so no page of
this phase has been looked at in either language. Not checked either: a production build;
migration 0011 against a real database (including its CHECK); the fill script against a real
database; the admin fields and the "English changed" note on a real page; how the longer
Vietnamese words fit the size tiles and buttons on a phone.

### Hand tests for the founder

1. Do the five steps under "What the founder does, in order".
2. Open `/vi`. The three collections in the header read Cá nhân, Doanh nghiệp, Không gian
   sống. Open one: the page, its category chips and its design cards are Vietnamese.
3. Open a design under `/vi`. Read the page against `docs/LANGUAGE_VERSIONS_L2_TEXT.md`.
   The sizes read Nhỏ, Vừa, Lớn, Rất lớn with the same measurements and prices as in English.
4. On a phone width, scroll the design page: the bar at the bottom says "Mua ngay".
5. Press "Mua ngay". The cart opens at `/vi/cart` in Vietnamese, with the same price.
6. Open `/vi/verse-library`, `/vi/how-it-works` and `/vi/custom` and read them.
7. Press the globe on each of those pages: the same page opens in English, unchanged.
8. In admin, Catalog, Categories: each row has "Vietnamese name (optional)". Type a name,
   save, and reload the `/vi` page: the new name shows. Empty it and save: the built-in name
   (or English) shows again.
9. Rename that category in English and save without touching the Vietnamese field. The
   `/vi` page no longer shows the Vietnamese name you typed. Back in admin the field shows it
   with "The English changed; check the Vietnamese". Tick the box and save: it shows again.
10. In admin, Catalog, Designs: give a design a Vietnamese title; check its `/vi` page and
    its card.
11. Change any other setting of a product (its status) and save: its Vietnamese text is
    unchanged.

## As built: Batch A (the information pages)

The founder saw `/vi/support` in English and asked for an audit and a list to work from. The
list is `docs/LANGUAGE_VERSIONS_CHECKLIST.md`; it replaces the plan's phases L3 and L4 as the
order of work (Batch B is the request path, Batch C the rest). Batch A is built from it.
Nothing was looked at in a browser: the dev server was not running.

### What was built

| Part | What | Where |
|---|---|---|
| Section | A third release section, `info`, released by default. Removing the word from `RELEASED_VI_SECTIONS` puts these pages back to English under `/vi` | `src/i18n/release.ts` |
| Sentences | Nine new dictionary sections, 198 sentences in each language | `src/i18n/en.ts`, `src/i18n/vi.ts` (`site`, `thumb`, `support`, `about`, `partners`, `orders`, `checkout`, `checkoutResult`, `legalPages`) |
| Support, About, Business Partners | Every sentence from the dictionaries; title, description, canonical and hreflang in the page's language | `src/app/support`, `src/app/about`, `src/app/business-partners` |
| Orders | On-screen words, the date ("vi-VN" on a Vietnamese page) and the order and shipment states by the database's codes | `src/app/orders/page.tsx`, `src/i18n/checkoutText.ts` |
| Checkout | On-screen words; Buy Now rows show the Vietnamese design and product names, size name and sides. The loader's English refusals are turned into Vietnamese by an exact lookup, as the cart's are | `src/app/checkout/*`, `src/i18n/checkoutText.ts` |
| Checkout result | All five states. A sentence with a bold order number is filled by `fillRich`, so each language keeps its own word order | `src/app/checkout/success/page.tsx`, `src/i18n/rich.tsx` |
| Site defaults | The default title, description, shared-link card and the organisation description follow the language and describe the keepsake shop. The default canonical `/` is gone: a page with no canonical of its own no longer claims to be the home page | `src/app/layout.tsx` |
| Terms, Legal | Stay English (D5). On a Vietnamese page: a Vietnamese browser title, one note that the English text applies, and the body marked `lang="en"`. Canonical is the English address; no `/vi` sitemap entry | `src/app/terms`, `src/app/legal` |
| Sitemap | `/business-partners` and `/support` at both addresses. About is not listed (nothing links to it) | `src/app/sitemap.ts` |

### What did not change

- What is charged, the Stripe call, the ledger, and what an order or cart row stores. The
  checkout loader gained one display-only field (`catalogRefs`: the ids of a Buy Now row's
  design and product) so the page can look up their Vietnamese names; nothing else reads it.
- The request the Pay button sends.
- Who may see an order on the result page.

### Still English on these pages, and why

- Item titles on `/orders` and `/checkout/success`: they are the titles the order stored.
- The exact sentence under the Pay button when the payment route refuses: the route has no
  `/vi` address and answers in English. A Vietnamese page says the reason in Vietnamese,
  chosen from the route's answer (see "Fixes after review"); a rarer reason reads as the
  general sentence (checklist row 32).
- A pricing check's own sentence on the "Item Unavailable" page: the Vietnamese page shows
  the standing sentence for that title.
- Old Studio rows: placement words, colour names, the licence card and licence codes.
- The body of Terms and Legal, on purpose.
- A buyer returning from Stripe lands on an English address, after paying and after
  cancelling (checklist row 35).

### English that was changed

About was rewritten for the keepsake shop; the site defaults, the Orders heading and empty
state, and three sentences on the result page were corrected. Each is listed for the founder
in `docs/LANGUAGE_VERSIONS_A_TEXT.md`.

### Tests

`tests/language-versions-a.test.ts` (14 tests after the review): keys, list lengths and marks
match and no English is left in the Vietnamese; Support's facts are in both languages; About
promises nothing new; the checkout lookup matches the loader both ways; the Pay button's
sentence for every status; every order state code has wording; dates; shared-link cards; the
release switch; and the guard described under A-M3 below. The guard cannot find a single
quoted word, a sentence built from pieces at run time, or text that arrives from another file
or the database.

Changed on purpose: `tests/language-versions-l2.test.ts` (the release lists now include
`info`; the sitemap list gains the two pages and no page is "English only" by name) and
`tests/language-versions.test.ts` (Business Partners is listed at both addresses).

### Hand tests for the founder

1. Open `/vi/support`: every sentence is Vietnamese; the globe leads to `/support`.
2. Open `/vi/about` and `/vi/business-partners`: Vietnamese; the email button still opens a
   message with the English subject "Business Partner Enquiry".
3. Open `/vi/orders` with no orders: the empty state is Vietnamese.
4. Put a design in the cart from `/vi`, go to checkout: heading, row, badges, summary and the
   note under the total are Vietnamese; prices are unchanged.
5. Open `/vi/checkout` with an empty cart: "Giỏ hàng của quý khách đang trống".
6. Open `/vi/terms`: the Vietnamese note at the top, the rest English.
7. Share `/vi/support` in a chat app: the card shows the Support page's own Vietnamese title
   and description and links to `/vi/support`. (A chat app keeps an old card for a while;
   use a link it has not seen.) Share `/vi/terms`: the card is English.
8. While payments are not set up, press Pay on `/vi/checkout`: "Thanh toán trực tuyến chưa
   mở..." with the support address, not "try again".

### Fixes after review (`docs/LANGUAGE_VERSIONS_A_REVIEW.md`)

Verdict: approve with fixes; the money and order path was confirmed unchanged. The payment
route, `CheckoutService`, pricing and everything stored are untouched by the fixes too.

| Finding | What changed |
|---|---|
| A-M1 | On a Vietnamese page the Pay button says why, chosen by `payRefusalText` (`src/i18n/checkoutText.ts`) from the route's answer: the route's two fixed "cannot be bought" sentences by exact match (item not available; design now Personalized, with the way forward), then the status: 429 "wait a moment", 503 "online payment is not open yet" with the support address and no "try again", and the general sentence for the rest. An English page is unchanged. |
| A-M2, A-L7 | The default shared-link card names no address and is English. Every translated page sets its own card through `pageCard` / `sectionCard` (address, title, description, language, twin). Terms and Legal carry an English card. Closes checklist row 33. |
| A-M3 | The guard reads files with the TypeScript parser (`tests/written-english.ts`): text between tags (beside expressions, with punctuation or entities, one word or more), `aria-label` / `title` / `alt` / `placeholder` of any length, and quoted wording in any kind of quotes. It ignores comments, `console.*`, class lists, import paths and object keys, and has a four-entry allow-list. It now covers the 33 files the checklist marks Done. The test's title says what it can see. The unused English menu default in `HeaderNavClient.tsx` was removed (the menu is always passed in). |
| A-M4 | Support asks for the request number and the e-mail address used, never the order link, and says to keep the link private. Founder to confirm. |
| A-M5 | The lookup test reads every refusal out of the loader and requires each title to be worded or named as one of the paused Studio's three; a message that is not a fixed sentence is allowed only under "Item Unavailable" and "Pricing Unavailable". |
| A-L1 | Left. A pricing check's own sentence reads as the title's standing message on a Vietnamese page; the test above keeps the case visible and row 32 says so. |
| A-L2 | The general "cannot check out" sentence no longer sends anyone to a cart: "try again later, or reach us through the Support page". |
| A-L3 | An order's date is formatted in one place (`orderDateText`): the business's time zone (America/Chicago) for everyone, "1 tháng 12, 2026" in Vietnamese. Time zone: founder to confirm. |
| A-L4 | FULFILLED is "Đã hoàn tất", PARTIALLY_FULFILLED "Đã hoàn tất một phần", COMPLETED "Hoàn thành"; only DELIVERED says "delivered". |
| A-L5 | A state code is looked up among the wording's own entries only. |
| A-L6 | The thumbnail's spoken label follows the foundation section, which is released whenever the cart or checkout is. |
| A-L8 | "Thi Bút" is drawn with `lang="vi"` in the two About sentences that name it. |
| A-L9 | "Each Personalized or Custom order has a private link", in both languages, on Support and the Orders empty state. |
| A-L10 | Left; checklist row 35 now names the cancel address too. |
| A-L11 | The organisation data points at `thibut-logo.png`, a file that exists. |
| About | Softened to what the site already promises elsewhere (made to order; cast by hand; personalized and custom pieces made only after approval). The sentences changed are listed in `docs/LANGUAGE_VERSIONS_A_TEXT.md`. "Resin" is in the site title, the About lead and the descriptions. |
| Register | "Quý khách" on Support, Orders, checkout and Business Partners; "bạn" on About, home and browsing pages; no "quý vị" (a test checks). |
| Checklist | Added `/api/download` answers (row 36), the order date's time zone, the unreachable Hero / creator / gallery components; rows 17, 32, 33 and 35 corrected. |


## As built: Batch B (the request path)

Rows 21 to 30 of `docs/LANGUAGE_VERSIONS_CHECKLIST.md`: the custom request form, the
Personalize form, their "received" pages, every refusal and upload message, the customer's
private order page, the sentences about deposits, refunds and approval, the emails to the
customer, and the request remembering its language. Nothing was looked at in a browser (the
dev server was not running) and no production build was run.

**It is built and held back.** The section is `request` in `src/i18n/release.ts`. It is not
in `RELEASED_VI_SECTIONS`, because these are promises the founder must read first
(`docs/LANGUAGE_VERSIONS_B_TEXT.md`). While it is held:

- the forms, the "received" pages, the private page and the emails read in English exactly
  as before, on `/vi` addresses too (English text, links staying in `/vi`, the English
  address as canonical);
- two things are live anyway, because they are not wording: a request records which wording
  its customer was shown and ticked (English, while held), and a form sent from `/vi` lands
  on the `/vi` "received" page.

**To release:** add `"request"` to `RELEASED_VI_SECTIONS` in `src/i18n/release.ts`. That is
the whole change. A request sent before the release was shown English wording, so it is an
English request and stays one: releasing switches no existing request to Vietnamese (see
"Fixes after review", B-M2). The "Before release" list at the end of this section comes
first.

### What the founder does, in order

1. `node --env-file=.env.local node_modules/prisma/build/index.js migrate deploy` (applies
   0012; it adds one table and changes nothing else).
2. `npx prisma generate`
3. `rm -rf .next`, then restart `npm run dev`.
4. Read `docs/LANGUAGE_VERSIONS_B_TEXT.md`, the first table line by line, and correct it.
5. When the wording is right: add `"request"` to the released list, and check the hand tests.

The same three commands are needed against the preview's database if it is a different one.

### Migration 0012, and a database that does not have it yet

`0012_request_locale` creates one table, `DesignRequestLocale` (`requestId`, `locale`,
`createdAt`), with a foreign key to the request that deletes with it. No existing table is
altered and no row is changed.

**The code is safe on a database without it.** It is a table of its own, not a column on
`DesignRequest`, for the reason 0011 was: the custom-order pages, actions and admin read
`DesignRequest` rows whole, and a new column would break every one of them until the
migration ran. (The directive asked for a column; this is the deviation, and the reason.)
Only three small functions touch the table (`src/lib/custom-orders/request-locale-store.ts`),
each on its own, outside any transaction, after the request is safely written, and none of
them throws: without the table, or with a database client generated before it, a request has
no remembered language, which reads as English. One log line says so, at most once a minute.
Nothing else about a request changes.

### What is stored about language and consent

| Fact | Where | Value |
|---|---|---|
| The language of the address the form was sent from | `DesignRequestLocale.locale` (0012) | `en` or `vi`. No row means English |
| The same, and which wording the customer ticked | the request's "submitted" event (`REQUEST_SUBMITTED`, `PERSONALIZED_SUBMITTED`), in its detail | `siteLocale: "vi"`, `consentText: "vi@2026-12-01"` |

`consentText` is the language of the sentences actually shown, with the date of the wording
(`CONSENT_TEXT_DATE` in `request-locale.ts`). While the section is held, a form on a `/vi`
address is shown in English, so the record says `en@...` although `siteLocale` is `vi`.
Change the date whenever a consent, deposit or terms sentence changes meaning. The event is
written inside the request's own write and needs no migration, so the consent record exists
even on a database without 0012. No consent version was recorded anywhere before this.
"Language on the piece" (`DesignRequest.language`) is a different thing and is unchanged.

### What was built

| Row | What | Where |
|---|---|---|
| 21, 23 | The two forms and their pages: every label, hint, choice, consent box, button and spoken label from the dictionaries; collection, occasion, size and design names in the page's language; what the forms post is unchanged | `requestPage`, `requestForm`, `personalizePage`, `personalizeForm` in `src/i18n/en.ts` and `vi.ts` |
| 22, 24 | The "received" pages | `received` |
| 25 | Upload messages: the route answers with a code beside its English sentence; the browser shows that code's sentence in the page's language. A refusal with no code shows the route's sentence in English and a general sentence in Vietnamese | `src/i18n/uploadText.ts`, `uploads` |
| 26 | Validation: the checks are built once per language from a table of sentences; the use cases take the language as a value | `formErrors`; `request-form.ts`, `personalize-form.ts`, `submit-request.ts`, `submit-personalized.ts` |
| 27 | The private page in the request's language, with a link to read it in the other | `privatePage`; `src/app/r/[token]/` |
| 28 | The Vietnamese of every sentence in `customer-text.ts`, name for name, and of the status sentences | `customer-text.vi.ts`, chosen by `customer-words.ts` |
| 29 | Customer emails in the request's language, with a plain-text part | `requestEmails`; `emails.ts` |
| 30 | The request's language; `/vi` through the form redirect; the receipt at both addresses | `request-locale*.ts`, migration 0012, `form-state.ts` |

The English wording did not change. `customer-text.ts` is untouched. The English dictionary
sentences are the ones the pages and the code had: a script looked for each of the 218 in
the previous source and found 210 word for word; the other 8 are sentences that used to be
put together from parts ("Names is too long.", "The date can be at most 120 characters.",
the two "I agree to the terms" lines) and one new general refusal that only a Vietnamese
page shows. The tests written before this batch pass on the English.

### The private page's language

The page has one address and no `/vi` form. It is shown in the language its request was
sent in. `?lang=en` or `?lang=vi` shows it in the other language for that visit; it never
changes what is stored, and a link at the foot of the page offers it.

How `<html lang>` and the header learn it: the proxy cannot read the database, so the
language travels in the address. The proxy marks `/r/<token>?lang=vi` Vietnamese (only that
exact value, only the page itself, not its files, and only while the section is released).
When a Vietnamese request is opened with no `lang`, the page sends the browser once to the
same address with `?lang=vi`; it only ever does this when the address has no `lang`, so it
cannot loop. After that the whole document is one language: `<html lang>`, the header, the
footer and the page. If the mark and the address ever disagree, the page is drawn in the
document's language, in full. The forms on the page carry the language being read, so an
answer comes back in it. The header's globe is not shown here (phase L1).

Emails link to the one private address, without `lang`.

### The receipt cookie

(Changed after the review: B-L5.) The "received" page reads the request number and the link
from a sealed cookie tied to that page's exact path. A Vietnamese address is the English one
with `/vi` in front, so a cookie on the English path never reached `/vi/...`. The actions
set ONE cookie, whose path is the "received" address of the page the form was sent from,
and redirect there. So the link is shown at that one address, for the 15 minutes the cookie
lives, and the sentence beside it now says so. Pressing the globe on a "received" page
shows the other language's page without the receipt (its "your request is with us"
sentence). Nothing wider is set, and the cookie is unchanged otherwise.

### Tests

- New: `tests/language-versions-b.test.ts` (15 tests) and `tests/language-versions-b2.test.ts`
  (5 tests): the dictionaries; the Vietnamese
  module name for name, every branch, with the same numbers and the same count of sentences
  as the English; validation in both languages with the English written out as it was;
  sending a request (language stored, consent recorded, nothing stored when the language is
  not given); migration 0012 against the schema; the language store with the table, without
  it and with a refusing database; held and released; the receipt at both addresses; the
  private page's rules and the proxy as shipped; every email kind in both languages with the
  one link; every upload refusal has a code; no English written into the finished files.
- Changed on purpose, none weakened:
  - `tests/custom-orders-schema.test.ts`: the receipt cookie is now checked as one cookie
    per address with an exact path (and never `/`); the deposit rule is read through
    `text.formPaymentSentences`.
  - `tests/custom-orders-workflow-schema.test.ts`: "Concept preview" is checked in the
    dictionary and on the page; the result-code lookup moved to `result-codes.ts` and is
    checked there (own entries only); the actions may read `lang` and redirect through
    `privatePageAddress`, which is exercised with bad input; the submit call carries the
    language; pages import `customer-words`.
  - `tests/personalized-templates-schema.test.ts`, `tests/personalized-templates-fixes.test.ts`:
    the same adaptations for the Personalized action, the swap action and the held page; the
    form's field list is read from the per-language builder.
  - `tests/language-versions.test.ts`: the proxy's matcher list gains `/r/:path*`.
  - `tests/language-versions-l2.test.ts`: 0011 is no longer the newest migration; the section
    list gains `request` (the released list is unchanged).
  - `tests/variant-dimensions.test.ts`: the size note is read from the dictionary and must
    equal the formatter's sentence.

### Still English after release, and why

- Quote line names and the reason for declining: typed by the founder per request.
- A Personalized order's price line: stored in English when the request is made.
- Admin, emails to the founder, logs.
- Shop order emails (`src/lib/email.ts`): Batch C.
- The Terms page the consent box links to (English only; a Vietnamese form says so).

### Checked, and not checked

Checked: type check; `eslint --max-warnings=0 src tests e2e`; the full test suite (only the
nine failures known in this environment); the English against the previous source.

Not checked: any page in a browser, in either language; a production build; migration 0012
and the language store against a real database; an email actually sent; the proxy's new
matcher entry on Vercel; the Vietnamese wording by a Vietnamese speaker. Suites that cannot
run in this environment do run in CI: they import API routes, actions and `src/lib` with a
replaced `next/headers`; the two form actions read the language through `actionLocale`,
which answers English when `headers` is not there.

### Hand tests for the founder

While held (as shipped):

1. Open `/vi/custom/request`. The form is in English. Send it. You land on
   `/vi/custom/request/received` and see your reference number (and the link, if email is
   not set up). Press the globe: the English page says your request is with us, without
   the number or the link (they are shown at the one address the form was sent from).
2. Open the private link. It is in English. There is no language link at its foot.
3. Send a request from `/custom/request`. Nothing differs from before.
4. In the database, `DesignRequestLocale` has a row for each new request, and both say `en`:
   the first was sent from `/vi` but showed English wording. In admin, both show "Customer
   language: English".

After adding `"request"` to the released list (restart the dev server):

5. `/vi/custom/request` is in Vietnamese. Leave the name empty and send: the refusals are in
   Vietnamese. Add a photo over the limit of five: the message is in Vietnamese.
6. Send it. The "received" page is in Vietnamese.
7. Open the private link from step 6: the address gains `?lang=vi` (and a short `v=` mark,
   see B-L4) and the whole page, header included, is in Vietnamese. Press the English link
   at the foot: the same page in English, `?lang=en`. Open the links from steps 1 and 3:
   both English, each with a Vietnamese link at the foot. The request from step 1 was sent
   before the release and stays English.
8. In admin, send a quote for the Vietnamese request (type the line's name in Vietnamese).
   The email is in Vietnamese and its link is the plain `/r/...` address.
9. On the private page in Vietnamese, accept the quote: the thank-you line is in Vietnamese
   and the address still says `lang=vi`.
10. Open `/vi/design/<a template design>/personalize`: Vietnamese; send a photo; the same.

### Fixes after review

The review is `docs/LANGUAGE_VERSIONS_B_REVIEW.md` (merge while held: approve; release:
approve with fixes). One commit answers it. The section is still held. Nothing here changes
a workflow transition, the deposit computation, a cap, how a link token is made, checked or
stored, or where files are kept.

| Finding | What changed | Where |
|---|---|---|
| B-M2 | A request's language is the wording its customer ticked, not the address. A `/vi` form sent while held shows English, is stored as `en`, and stays English after release. Releasing switches no existing request | `consent-text.ts` (`decideConsent`), both form actions, `submit-request.ts`, `submit-personalized.ts` |
| B-M3 | The form carries what it showed (two hidden fields written by the server); the server cross-checks and refuses on any disagreement. The version is a fingerprint of the sentences plus a date, and a test fails when a sentence changes without it. See "What is stored about language and consent" above | `consent-text.ts`, `form-state.ts`, both forms and their pages, `tests/language-versions-b3.test.ts` |
| B-M1 | Admin shows "Customer language: Vietnamese / English / Not recorded", read from the stored record: a column on the request list, a field in the request's Brief, and a field in the Studio's and the editor's request panel. On the quote editor, for a Vietnamese request only: "This customer reads Vietnamese: type quote lines and messages in Vietnamese." Admin is English otherwise | `custom-orders/page.tsx`, `custom-orders/[id]/page.tsx`, `tool-context*.ts`, `RequestContextPanel.tsx`, `request-locale.ts` |
| B-L1 | Both calls that store the language are inside try/catch: a store that throws no longer loses the customer their answer | `submit-request.ts`, `submit-personalized.ts` |
| B-L2 | A request with no language row is read from its own "submitted" event (read only), and the row is then written back by one small write of its own, outside any transaction. An event that recorded no wording gives nothing: the address alone is never used | `request-locale-access.ts`, `consent-event.ts` |
| B-L3 | The "too many tries" redirect keeps the language being read | `src/app/r/[token]/actions.ts` |
| B-L4 | The language redirect and the request after it count as one view. See below | `view-pass.ts`, `src/app/r/[token]/page.tsx`, `result-codes.ts`, `runtime.ts` |
| B-L5 | "Save this link now: it is shown here only for the next 15 minutes." in both languages, and the receipt cookie is set for the address the form was sent from only | `received.saveLink`, `PERSONALIZED_RECEIVED_SAVE_LINK`, both form actions |
| B-L6 | A test holds the English each Vietnamese status sentence was translated from and fails when `status.ts` changes one. The unreachable `APPROVED` entry is gone (the type no longer allows one) | `customer-text.vi.ts`, `tests/language-versions-b3.test.ts` |
| B-L7 | Listed below | this file |
| B-L8 | Left as it is, noted: the plain-text part of an email greets with the name as typed, unescaped (correct for plain text). A mail program may turn an address typed as a name into a link. The HTML part already showed the same text | `emails.ts` |
| B-L9 | The released path now runs in tests while held: the private page's language decision (`privatePageLanguage`), the proxy's mark (`markedLocale`) and `emailLocale` each take "released" as a value. The two loosened assertions are back to full strength: each field an action reads is read in exactly one place and the list is compared without de-duplication; each customer page must import `customer-words` and may not import `customer-text` (the cart action imports `customer-text`, as before Batch B) | `request-locale.ts`, `src/i18n/locale.ts`, `emails.ts`, three test files |
| B-L10 | Checklist row 27 names the stored-English price line and the English-only Terms behind the consent link | `docs/LANGUAGE_VERSIONS_CHECKLIST.md` |

**B-L4, counting a view once.** The private page counts each request against the
connection before it asks the database (120 an hour), so a wrong guess always costs. A
Vietnamese request opened at its bare address is redirected to `?lang=vi`: one view, two
requests, two counts. The limiter can only count, not give back, and it must run before
the link is looked up. So the redirect now carries a pass (`&v=...`): a keyed fingerprint
(HMAC, a key of its own derived from the server secret) of this link, this connection and
the current minute. A request arriving with a pass that holds is counted in a bucket of
its own with a limit of one, not against the connection; a second use of the same pass is
counted against the connection like any request. This weakens nothing: a pass exists only
after a counted request that opened a real link, it cannot be made without the key, and it
frees exactly one request, so free requests never outnumber counted ones and a wrong guess
costs exactly what it did. Without a server secret there is no pass and both requests are
counted, as before. The pass is not a secret that opens anything, is never logged, and no
form answer or language link carries it. Not verified against the real limiter store
(Upstash); the tests run it against an in-memory one.

**B-L7, what changed while held (none changes a sentence a customer reads, except the two
marked):**

- The two form pages have their own Open Graph card (English, their own address).
- The private page's `<main>` has `lang="en"`.
- A result code in the address is matched by a table's own entries only.
- Each new request's language is written to the new table, and a database without migration
  0012 logs one fixed line at most once a minute.
- Customer emails have `lang="en"` on their wrapper and a plain-text part.
- New in this commit: both forms post two more hidden fields, and a form whose fields
  disagree with the server is refused with the "reload" sentence (in practice only a page
  left open across a deploy that changed a consent sentence).
- New in this commit, a changed English sentence: "Save this link now: it is shown here
  only for the next 15 minutes." (was "it is shown here once").
- New in this commit: the receipt is readable only at the address the form was sent from
  (after Batch B part 1 it was readable at both; before Batch B, at the English one).
- New in this commit: admin shows the customer language.
- New in this commit: a Vietnamese request's bare private address redirects with a `v=`
  mark once released (nothing redirects while held).

**Wording changed in this commit (founder to confirm, all in
`docs/LANGUAGE_VERSIONS_B_TEXT.md`):** the two "save this link" sentences in both
languages; deposit rule sentence 6 in Vietnamese now keeps the condition ("... cho đến khi
số tiền còn phải trả sẽ xuống dưới {floor}% ..."), matching the sentence beside a change;
"Sides" is "Số mặt có hình" on the design page (L2), the form and the private page (was
"Số mặt in"); a Vietnamese form says under its terms tick box that the Terms are in English
only and the English text applies; the new "reload" refusal.

**Not handled.** If parts 1 and 2 of Batch B were ever run against a real database before
this commit, a request sent from `/vi` then has a `vi` row although it showed English. No
such deployment is known (the branch was not released). Its event says `consentText:
"en@2026-12-01"`, so such rows can be found and corrected by hand.

**Tests.** New: `tests/language-versions-b3.test.ts` (8 tests): the fingerprint against
the sentences; the consent decision, case by case; both forms and both actions; the event
fallback and its write-back; the admin's view; the released paths of the private page, the
proxy and the emails; the view count (one view one count, replays, forged passes, a guesser
gains nothing); the wording changes. Changed: `language-versions-b.test.ts` (the request's
language is the wording ticked; a throwing store; one receipt cookie),
`language-versions-b2.test.ts`, `custom-orders-schema.test.ts`,
`custom-orders-workflow-schema.test.ts` and `personalized-templates-schema.test.ts` (the
two assertions restored, the view count, the busy redirect, the submit call carrying the
consent decision).

**Checked:** type check; `eslint --max-warnings=0 src tests e2e`; the full suite (549
tests, 540 pass, the nine failures known in this environment). **Not checked:** anything in
a browser; a production build; a real database (the event fallback and the admin's reads
are typed by hand against the schema and run against fakes); the real rate-limit store; an
email; the Vietnamese by a Vietnamese speaker.

### Before release

In this order:

1. **The founder reads `docs/LANGUAGE_VERSIONS_B_TEXT.md` line by line**, the commitments
   table first, and settles "Founder to decide" (including the lines marked "changed after
   the review").
2. **Counsel answers the five questions** at the top of that file ("For counsel"). An
   answer that changes a consent sentence changes the fingerprint: the test says what to
   update.
3. Migration 0012 is applied and `prisma generate` run, on every database the site uses.
4. **Flip the switch**: add `"request"` to `RELEASED_VI_SECTIONS` in `src/i18n/release.ts`.
5. **Hand tests in both languages** (the list above), including: a `/vi` request sent
   before the flip stays English; a `/vi` request sent after it is Vietnamese on its page
   and in its emails; admin shows the right customer language for both; a page opened
   before the flip and sent after it is recorded as English.
