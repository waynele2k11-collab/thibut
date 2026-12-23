---
name: thibut-bilingual-editorial-ui
description: Rules for pages, components, customer and artist wording, src/i18n, metadata and SEO in Thi Bút. Use before building or changing anything a visitor, customer or artist reads.
---

# Bilingual editorial UI

## Design (DESIGN.md is authoritative)

- Tailwind with Stitch tokens only: `bg-background`, `text-primary`, `text-secondary`,
  `border-surface-variant`, `font-headline-md text-headline-md`, `px-margin-mobile
  md:px-margin-desktop`, `max-w-container-max`, `gap-gutter`. No `[#hex]` classes, no raw
  `text-4xl`, no `shadow-lg` on cards, at most two justified `style={{`.
  `tests/frontend-design-a11y.test.ts` enforces this.
- Icons from `lucide-react`. Light mode only. Corners `rounded` or `rounded-lg`.
- Touch targets at least 44px (`min-h-11`); no text below 12px; visible focus rings; works at
  390px wide. Use the shared primitives in `src/components/ui/`.
- `ConceptRenderBadge` (`src/components/catalog/ConceptRenderBadge.tsx`) on every image that is
  not a photograph of a finished piece (APR-009). Never remove it.

## Honest wording

- Products are "crystal-look resin" (or the material set per design), never "glass" or "crystal".
- Pieces are made to order with trusted local makers; never claim "made in our studio".
- An artist's design says "Hand-made artwork, reproduced" / "Tác phẩm vẽ tay, in lại theo đơn".
- While online payments are Off, pages show prices to read and "Request This Design", not
  Buy Now. Never promise anything the current switch does not offer.

## Two languages

- Every sentence is in `src/i18n/en.ts` and `src/i18n/vi.ts`; read with `getSectionDictionary`
  or `getLocaleDictionary` (`src/i18n/server.ts`). A section shows Vietnamese only once released
  (`src/i18n/release.ts`).
- Vietnamese addresses the reader as **"bạn"**, never "quý khách"
  (`tests/vietnamese-voice.test.ts`). Emails greet "Chào bạn," / "Chào {name},".
- Addresses: English words in both languages; Vietnamese is the same path under `/vi`. Use
  `Link` from `src/i18n/Link.tsx` and `localePath`. Shop addresses come from
  `src/lib/shop-paths.ts` only (a test fails on a typed shop address).
- The language switch keeps the safe part of the query string (`safeQuery` in
  `src/i18n/locale.ts`).
- Admin is English only and has no `/vi` address. `/r/<token>` has one address and takes
  `?lang=vi`.

## Search engines

- Each page sets its title, description, canonical address and language alternates
  (`sectionAlternates`, `sectionCard`). A filtered list is canonical to its unfiltered page.
- `/studio`, `/adm`, `/r` are noindex and never in the sitemap. Hidden artists and designs are
  never listed or described in structured data. Structured data never claims a price, rating or
  review the page does not show.
