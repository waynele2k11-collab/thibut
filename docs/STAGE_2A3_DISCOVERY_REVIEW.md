# Stage 2a-3 (Wave 2 Discovery) Review — 2026-12-23

**Verdict:** Wave 2 is well-structured on its core security invariants — zero AI calls touch artwork, no unpublished/hidden designs or unconfirmed artists leak into discovery or the homepage, diacritic-insensitive search is linear-time and ReDoS-proof, migration `0027` is strictly additive, and `tsc --noEmit` + `eslint --max-warnings=0` pass. All **1 High**, **7 Medium**, and **5 Low** findings reported below have been **FIXED** with automated regression tests in `tests/shop-filters-search.test.ts`.

---

## Findings Summary

| ID | Severity | Area | File:Line | Summary |
|---|---|---|---|---|
| **W2-H1** | **High** | Personalize / Fulfillment | `src/lib/custom-orders/submit-personalized.ts:183-184` | Selected library `verseId` is stored with `verseText: null`; Admin & Studio only read `verseText`, showing `"None"` |
| **W2-M1** | **Medium** | Reliability / SEO | `src/app/shop/style/[style]/page.tsx:28-32` | Uses `loadArtListsForShop()` instead of `loadArtListsStrict()`, turning transient DB errors into false 404s |
| **W2-M2** | **Medium** | Discovery Accuracy | `src/lib/catalog/artworkAttributeStore.ts:178-188` | Size facet ignores `loadOfferedSizes` for `ARTWORK` designs and includes `QUOTE_ONLY` product variants |
| **W2-M3** | **Medium** | Landing Pages / IA | `src/lib/catalog/artworkAttributeStore.ts:111-112, 222-233` | Format classification dumps all `living` items (altar accessories, tabletops, trays) into Wall Art and excludes all `personal` tabletop keepsakes from Counter Display |
| **W2-M4** | **Medium** | Migrations / Resilience | `src/lib/catalog/artworkAttributeStore.ts:58-89, 135` | Direct `designStyles` join breaks migration `0023` tolerance; `loadDesignAttributes` lacks missing-table backoff and error logging |
| **W2-M5** | **Medium** | Bilingual Search | `src/lib/catalog/artworkAttributeStore.ts:150, 191-203` | Search indexes stale `CatalogTextVi` without `currentStored` check and misses `DESIGN_REFERENCE` Vietnamese on English `/shop` |
| **W2-M6** | **Medium** | Discovery UX | `src/lib/catalog/shopFilters.ts:142-149`, `src/components/catalog/ShopFilterBar.tsx:111-116, 164-220` | Active filters with 0 catalog options (or when mobile drawer is closed) are hidden and cannot be cleared individually while still submitted in hidden form inputs |
| **W2-M7** | **Medium** | SEO / Routing Hygiene | `src/app/shop/wall-art/page.tsx:23-42`, `src/app/shop/counter-display/page.tsx:23-42`, `src/app/sitemap.ts:100-101`, `src/lib/shop-paths.ts:65` | Empty format landing pages stay indexed and listed in `sitemap.ts`; `"counter-display"` is unreserved |
| **W2-L1** | **Low** | Bilingual / A11y / UX | `src/components/custom/PersonalizeForm.tsx:142-171`, `src/lib/custom-orders/submit-personalized.ts:161` | Untranslated English `verse.occasion` in `/vi` `<select>`, missing `aria-describedby`, generic field error |
| **W2-L2** | **Low** | i18n / Stitch / UX | `src/components/catalog/ShopFilterBar.tsx:103, 126-135, 156, 193` | `<form action>` uses section `locale` instead of `useLocale()`, `maxLength={120}` vs cap `80`, missing `font-label-caps` pair & unused i18n keys |
| **W2-L3** | **Low** | Prisma Schema Parity | `prisma/schema.prisma:22-38`, `prisma/migrations/0027_artwork_attributes/migration.sql:29` | GIN index on `DesignAttribute.artworkColors` is in SQL migration but not modeled in `prisma/schema.prisma` |
| **W2-L4** | **Low** | Performance / UX | `src/app/shop/style/[style]/page.tsx:48, 74`, `src/app/sitemap.ts:46, 62` | Duplicate DB catalog reads in `ShopStylePage` and `sitemap.ts` |
| **W2-L5** | **Low** | SEO | `src/app/shop/style/[style]/page.tsx:50-51` | Redundant `?style=` query param on `/shop/style/[style]` does not trigger `robots: { index: false, follow: true }` |

---

## Detailed Findings & Resolution Plan

### High
- **W2-H1 (`submit-personalized.ts`):** Snapshot `verseText: selectedVerse ? libraryVerseText(selectedVerse, "both") : null` and `language: selectedVerse ? "both" : "en"` so Admin and Studio always display the exact chosen curated verse.

### Medium
- **W2-M1 (`src/app/shop/style/[style]/page.tsx`):** Use `loadArtListsStrict()` so transient database errors surface via the error boundary instead of returning 404.
- **W2-M2 (`src/lib/catalog/artworkAttributeStore.ts`):** Restrict size facet options to `ACTIVE` products only and filter `ARTWORK` designs through `loadOfferedSizes` + `sizeIsOffered`.
- **W2-M3 (`src/lib/catalog/artworkAttributeStore.ts`):** Replace division-wide catch-alls with explicit format classification rules matching `src/lib/catalog/divisions.ts` (Wall Art: wall-art / calligraphy-scroll / poster / framed / art prints; Counter Display: tabletops, business signage, QR/stands, and personal tabletop keepsakes; never mixing altar accessories/incense burners/trays into Wall Art).
- **W2-M4 (`src/lib/catalog/artworkAttributeStore.ts`):** Replace direct `designStyles` join with `loadDesignChoicesForShop(ids)` (tolerating missing migration `0023`), add a 60s `skipUntil` holdoff when migration `0027` is missing in `loadDesignAttributes`, and log `error.name` on unexpected DB failures.
- **W2-M5 (`src/lib/catalog/artworkAttributeStore.ts`):** Use `localizedText("vi", { name: meta.title, description: meta.description }, storedVi, DESIGN_REFERENCE.get(design.slug))` so search never indexes stale Vietnamese text and always includes current `DESIGN_REFERENCE` Vietnamese on English `/shop`.
- **W2-M6 (`src/components/catalog/ShopFilterBar.tsx`):** Render an always-visible active-filter chip strip whenever `hasActiveShopFilters(filters)` is true (covering `q` and every active facet, even if its facet list is empty or the mobile drawer is closed), with one-click individual removal links.
- **W2-M7 (`src/app/shop/wall-art/page.tsx`, `src/app/shop/counter-display/page.tsx`, `src/app/sitemap.ts`, `src/lib/catalog/categoryRules.ts`):** Emit `robots: { index: false, follow: true }` when format landing pages have 0 matching designs, list them in `sitemap.ts` only when non-empty, and reserve `"counter-display"` in `RESERVED_SEGMENTS`.

### Low
- **W2-L1 (`PersonalizeForm.tsx`, `submit-personalized.ts`):** Localize `verse.occasion` via `dictionary.verse.occasions`, add `aria-describedby`, and return `formWords(locale).verseFromList` for invalid `verseId`.
- **W2-L2 (`ShopFilterBar.tsx`):** Use `useLocale()` for `formAction`, align `maxLength={MAX_SEARCH_QUERY_LENGTH}`, pair `font-label-caps text-label-caps` everywhere, and use `s.filtersActiveCount` and `s.formatsHeading`.
- **W2-L3 (`prisma/schema.prisma`):** Add `@@index([artworkColors], map: "DesignAttribute_artworkColors_gin_idx", type: Gin)` to `model DesignAttribute`.
- **W2-L4 (`artworkAttributeStore.ts`, `sitemap.ts`):** Memoize per-request discovery loads with React `cache()` and pass `englishDesigns` into `loadActiveShopStyleSlugs` and format sitemap checks.
- **W2-L5 (`src/app/shop/style/[style]/page.tsx`):** Include `Boolean(rawParams.style)` in `shouldNoIndex`.

---

## Checked and Sound
- Zero AI calls across all Wave 2 color/search/filter modules (`tests/artist-work-no-ai.test.ts` passes).
- Strict publication, visibility, category, and artist-confirmation gates inherited from `listShopDesigns` and `loadVisibleArtists`.
- Linear-time diacritic-insensitive search with zero dynamic `RegExp` (ReDoS-proof).
- Strictly additive migration `0027_artwork_attributes` with `CHECK` constraints and `ON DELETE CASCADE`.
- Strict `"bạn"` Vietnamese voice, zero `"quý khách"`, zero `"check back"`, and Stitch design token compliance.
