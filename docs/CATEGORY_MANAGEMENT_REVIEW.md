# Category management: independent review

Commit `7d1f4d6` on `feat/studio-samples` (base `5ea2218`). Read-only review; the only file written is this one.
Only what was confirmed by reading the code, running the tests or running probe scripts is reported.

## Summary

No blocker. Two High findings, both small to fix:

- **CM-H1**: a category the founder adds in admin appears in the public custom request form, but choosing it is refused with "Choose an occasion."
- **CM-H2**: if the new code goes live before migration 0008 is applied, the division, category and design pages fail (the header, footer, home page and sitemap fall back correctly).

**Can a category action break an existing route?** No. Category addresses only exist as `/<division>/<segment>` and the division is one of three fixed words, so a segment named `custom`, `design`, `cart`, `adm`, `api`, `r`, `catalog-image`, `checkout` or `orders` only produces `/living/cart` and the like; it cannot shadow `/cart`. There is no static route under `src/app/[division]/`. Divisions cannot be created, deleted or have their address changed through any action (probe: the subcategory actions answer "Category not found." for a division id).

**Can a category action lose designs?** No design is deleted by any action. Delete is refused while any design (any status: `design.count({ categoryId })` has no status filter) or any custom request names the category, and the final `DELETE` itself carries `designs: none` and `children: none`. The database foreign key `Design.categoryId` is `ON DELETE SET NULL` (baseline migration, line 1292), so even in the narrow race in CM-L1 a design would lose its category, never be removed. Bulk move is one `UPDATE` statement (all or nothing).

## Checks run

| Check | Result |
|---|---|
| Type check (`tsc`, temp tsconfig in /tmp, `.next` excluded) | `src/` and `tests/`: 0 errors. (7 errors in unrelated files under `scripts/`, which the repo's own tsconfig excludes; none in `seed-keepsakes.ts`.) |
| `node --import ./scripts/test-loader.mjs --test 'tests/**/*.test.ts'` | 370 tests, 361 pass, 9 fail. All 9 are environmental (missing Linux `sharp`, `@resvg/resvg-js-linux-x64-gnu`, Prisma engine). No assertion failure. All of `category-management`, `studio-samples`, `catalog-image-variants`, `admin-sign-in-wiring` pass. |
| ESLint on the changed `.ts`/`.tsx` files | Clean (exit 0). |
| Probe scripts on the pure rules and use cases (in-memory store) | Results quoted in the findings below. |

## Blocker

None.

## High

### CM-H1 Admin-created categories are refused by the public custom request form
- **Where**: `src/app/custom/request/actions.ts:69` (`parseCustomRequestForm(raw)` with no second argument); default is `SEED_OCCASION_INDEX` in `src/lib/custom-orders/request-form.ts:169-172`.
- **Scenario**: the founder adds "Lễ Vu Quy" under Personal. The form page lists it (it reads the live tree). A shopper picks it and submits. The action's first validation uses the built-in list, finds no `le-vu-quy`, and returns "Please check the marked fields. / Choose an occasion." before `submitCustomRequest` (which does use the live tree) is reached. The commit's own test asserts this result for the default list (`tests/category-management.test.ts`, "custom form" test: `parseCustomRequestForm(validForm({ division: "personal", occasion: "le-vu-quy" })).ok === false`).
- The reverse also holds at this first step: an occasion hidden or deleted in admin passes the first check (it is then correctly refused by the second).
- **Fix**: in the action, load the index once (`occasionIndex(await loadCategoryTree())`) and pass it to `parseCustomRequestForm`, or drop the pre-parse and rely on the use case. Add a test that the action file never calls the parser with one argument.

### CM-H2 Division, category and design pages fail between deploy and `migrate deploy`
- **Where**: `src/lib/catalog/keepsakeCatalog.ts:143-154` (`getCatalogDivision`, `include` on `Category`), `:201-204` (`getCatalogDesign`, `category: { include: { parent: true } }`). Neither is wrapped.
- **Scenario**: the new Prisma client selects every `Category` column, including `description`, `version`, `updatedAt`. Until 0008 is applied these queries throw, so `/personal`, `/personal/<category>` and `/design/<slug>` show the error page. `loadCategoryTree` does fall back (header, footer, home, sitemap, custom form survive), which hides the problem on the home page.
- **Fix**: apply the migration before the code goes live. It is additive, and the old code works with the new columns (defaults cover inserts). Write that order into the deploy steps. Optionally change the two queries to explicit `select`s so the storefront never depends on admin-only columns.

## Medium

### CM-M1 A hidden division or category still sells its designs, and the design page links to a missing page
- **Where**: `keepsakeCatalog.ts:188-196` (`listFeaturedDesigns`: no category filter), `:198-204` (`getCatalogDesign`: no `active` check); `src/app/design/[slug]/page.tsx:37-40` (back link).
- **Scenario**: the founder hides "Business" ("its menu item and pages are off"). Its published designs still appear in the home page's featured row, open at `/design/<slug>`, can be bought, and their back link goes to `/business/<category>`, which is now "not found". The admin text does say designs keep their own pages for a hidden *category*; for a hidden *division* the message suggests everything is off.
- **Fix**: decide the rule. Either filter featured designs by `category.active` and `parent.active` and point the back link to home when the category is not visible, or say plainly in the admin message that designs stay on sale.

### CM-M2 A cleared description comes back from the built-in list
- **Where**: `src/lib/catalog/categoryTree.ts:130` and `:138` (`clean(row.description) ?? seed text`); `scripts/seed-keepsakes.ts:89-92, 109-112`.
- **Scenario**: the founder empties the description of Wall Art and saves ("Wall Art saved."). The shop still shows "Dimensions, theme, colors, frame, layers." Probe confirmed. A re-run of the seed also writes the text back because it fills every `description: null`. The same happens to a brand-new category created at an address the built-in list knows.
- **Fix**: after 0008 plus one seed run every row has its text, so remove the read-time fallback (or store an empty string for "deliberately empty" and only fall back on `null`).

### CM-M3 Re-running the seed can stop with an error, and can bring categories back
- **Where**: `scripts/seed-keepsakes.ts:245` (`findUniqueOrThrow` on `personal-wedding-engagement` / `personal-parents-family`), `:93-106`.
- **Scenario 1**: after the founder changes the address of, or moves, one of the two categories the reference designs use, the seed throws at line 245 part-way through.
- **Scenario 2**: the developer's statement is accurate (subcategories are created only for a division with no children), but that means a division the founder emptied on purpose gets all its reference categories back. Addresses kept by a redirect are not checked either.
- **Fix**: skip a reference design whose category is missing; create reference subcategories only when the division row itself was just created.

### CM-M4 "Move designs" is one click with no confirmation and no undo
- **Where**: `src/app/adm/admin/(panel)/catalog/categories/page.tsx:411-434`; `categoryAdmin.ts` `moveCategoryDesigns`.
- **Scenario**: the select defaults to the first other category. One click moves every design (drafts included) there; afterwards nothing records which designs came from where, so it cannot be reversed in bulk. The target may be hidden or in another division (a hidden target gets a warning sentence only after the move).
- **Fix**: require the same confirm tick as delete, checked on the server, and start the select on an empty "Choose…" option.

## Low

- **CM-L1 Delete race** (`categoryAdminStore.ts:234-240`): the conditional `DELETE` evaluates "no designs" on its own snapshot. A design saved into the category in the same instant could commit just before the delete; the foreign key then sets that design's category to null (design kept, uncategorised). Needs two simultaneous admin actions; the single founder is unlikely to hit it. Fix: run the count and delete in one serializable transaction, or lock the row.
- **CM-L2 Request submitted during a delete**: requests store `division` and `occasion` as text, not an id, so a request created between the count and the delete keeps the name of a deleted category. Same narrow window.
- **CM-L3 A typed address equal to a division name is refused, an automatic one is not** (`categoryRules.ts:83` vs `categoryAdmin.ts:209`): probe: name "Living" in Personal creates `/personal/living`. Harmless for routing, inconsistent. Apply the same check to generated segments (number them).
- **CM-L4 Full-width and ligature letters are dropped from addresses** (`categoryRules.ts:53-63`): probe: "Ａｂｃ ﬁne" becomes `ne`. Use NFKD before stripping.
- **CM-L5 Stale address in an open form**: a shopper with the form open while an address changes gets "Choose an occasion." Requests already stored are updated in the same transaction as the address change (confirmed atomic, `categoryAdminStore.ts:194-221`).
- **CM-L6 Fallback list** (`categoryTreeLoader.ts:26-33`): on a database error the header and footer show the three built-in division names (a hidden division's link reappears, renamed ones revert) for that request. The pages behind them need the database anyway. Acceptable; the sitemap is the one place a build-time error could be kept until the next admin change.
- **CM-L7 Wrong message on an address race**: a unique clash inside `changeSlug` is reported as "changed in another tab".
- **CM-L8 Admin page cost**: three count queries per subcategory on every load (`categoryAdminStore.ts:289-303`); about 90 queries today.
- **CM-L9 All three divisions hidden**: the home page shows "Our Collections" over an empty grid.

## Verified as correct

- **Reorder and versions**: reorder recomputes from the current database order and writes positions 0..n in one transaction, so gaps and duplicates are repaired and two tabs cannot corrupt the order. Rename, hide, address change and delete all require the row's version; a rename from a tab opened before a reorder succeeds, a second stale rename is refused (probe). No lost rename found.
- **Redirects**: stored by category id, so A→B→C gives two redirects that both land on C in one hop, and going back to A removes A's redirect; a loop cannot be stored (probe). A new category cannot take an address that still redirects (typed: refused; automatic: numbered `wall-art-2`). The live category is looked up first; the redirect is consulted only when no visible category has the address. The target path is built from a fixed division word and a stored `[a-z0-9-]` segment, so no open redirect. Hidden target category or hidden target division: 404, not a redirect. Deleting a category removes its redirects (cascade).
- **Validation**: names 2-80, descriptions up to 300 (code points), NFC, hidden and bidi characters replaced, all on the server; ids and versions are pattern-checked; the confirm tick for delete is checked on the server (probe).
- **Caching**: the root layout reads `headers()`, so every page under it renders per request; no `generateStaticParams` remains; `revalidatePath("/", "layout")` runs after every action. The sitemap is the only cached output; per `node_modules/next/dist/server/lib/implicit-tags.js` every route carries the root layout tag, so it should refresh too (see "not verified").
- **XSS**: names and descriptions are rendered as text or metadata only; none reaches `dangerouslySetInnerHTML` or the JSON-LD block; sitemap entries are slugs.
- **Studio**: "Save as sample" validates against the table (exists, shown, division shown) and nothing else called the removed `createSubcategory`.
- **Migration 0008**: matches `schema.prisma`; additive; existing rows get `version 0` and the migration time; the Faith & Blessings insert finds Living by slug with no parent, and is skipped when a row with that slug exists under any name or hidden.
- **Tests**: the three touched test files were changed to match the new behaviour, not weakened; the new assertion in `catalog-image-variants.test.ts` (0007 follows 0006; later migrations do not touch the image tables) is a fair replacement.

## Guard table

| Action (`src/app/actions/category-admin.ts`) | First statement | Version checked | Confirm tick |
|---|---|---|---|
| `createSubcategoryFormAction` | `requireAdmin()` | n/a | n/a |
| `updateSubcategoryFormAction` | `requireAdmin()` | yes | n/a |
| `changeSubcategoryAddressFormAction` (address and move) | `requireAdmin()` | yes | no |
| `moveSubcategoryPositionFormAction` | `requireAdmin()` | no (by design) | n/a |
| `moveCategoryDesignsFormAction` | `requireAdmin()` | no | no (CM-M4) |
| `deleteSubcategoryFormAction` | `requireAdmin()` | yes | yes, server-side |
| `updateDivisionFormAction` | `requireAdmin()` | yes | n/a |
| `moveDivisionPositionFormAction` | `requireAdmin()` | no (by design) | n/a |
| Admin Categories page | `requireAdmin()` before any read | | |

## Missing test coverage

- The custom request action passing the live list (CM-H1 slipped through).
- The real store: the conditional delete, `changeSlug` transaction and `setOrder` are only exercised through a fake whose `remove` ignores children and whose ordering has no name tie-break.
- The category page's redirect-or-404 decision.
- Featured designs and design pages for hidden categories.

## Not verified

- Nothing was run against a database, a dev server or a build. Migration 0008 was read, not applied.
- That the cached `/sitemap.xml` really refreshes after an admin change, and that old addresses answer with HTTP 308 (not a 200 with a client redirect).
- Real Postgres behaviour of the delete race in CM-L1.

## Hand-test list for the founder

1. Add a category under Personal. Open the custom request form, choose it, submit. (Expected today: refused. CM-H1.)
2. Rename a category: menu, collection page and Studio show the new name at once; the address is unchanged.
3. Change a category's address, then open the old address: you land on the new one. Change it again: the first address still lands on the newest.
4. Move a category to another collection: old address redirects; its designs show under the new collection; an existing custom request shows the new collection.
5. Hide a category: gone from the collection page, the form and the Studio; its address shows "not found"; open one of its designs directly and check the home page (CM-M1).
6. Hide a collection: menu and footer links gone, its pages "not found". Show it again.
7. Try to delete a category with a design (also a draft): refused. Move its designs, then delete with and without the tick.
8. Open Categories in two tabs. Rename in one, then rename the same category in the other: the second is refused. Reorder in one, rename in the other: both work.
9. Empty a description and save: check whether the shop still shows the old text (CM-M2).
10. After any change, open `/sitemap.xml` and check it matches.

## Resolution (2026-11-28)

| Finding | Action |
| --- | --- |
| CM-H1 | Fixed. The public request action validates the occasion against the live category tree |
| CM-H2 | Fixed. Storefront reads tolerate a database without migration 0008. Rule: apply the migration first, then deploy. Admin design pages still need 0008 |
| CM-M1 | Fixed. A hidden category's designs leave every listing, keep their own pages, stay buyable and link back to the home page |
| CM-M2 | Fixed. An empty description stays empty |
| CM-M3 | Fixed. The seed installs the reference set once per database |
| CM-M4 | Fixed with a two-step confirmation and a log of moved design ids. No undo |
| Lows | Fixed, except the stale-form check uses a fingerprint of the occasion list instead of id plus version |

After the fixes: tests pass with no assertion failures; eight older suites cannot load in the review environment. Not verified: anything against a real database or a browser. The fixes have not had a second independent review.
