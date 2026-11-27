# Studio samples review (commit fcb921d, branch feat/studio-samples)

Independent review, 27 November 2026. Read-only: no code, database, migration or network was touched. Only this file was written.

## Scope

`git diff 1d539ec fcb921d` (20 files): the Admin Studio sample builder (`src/components/studio/sample/`, `src/lib/studio/sample/`), "Save as sample" (`src/app/api/admin/studio/samples/route.ts`, `src/lib/catalog/catalogImageStore.ts`, `saveCatalogDesign.ts`), the public image route (`src/app/catalog-image/[file]/route.ts`, `serveCatalogImage.ts`, `catalogImages.ts`), migration `0006_catalog_images`, the "Faith & Blessings" subcategory, and `tests/studio-samples.test.ts`. Next.js is 16.3.0; its bundled docs (`node_modules/next/dist/docs/`, image component and version-16 upgrade guide) and the image optimizer source (`node_modules/next/dist/server/image-optimizer.js`) were read before judging images. fabric is 7.4.0.

## What was run

| Check | Result |
| --- | --- |
| Type check, temporary tsconfig in /tmp, `.next` excluded | `src/` and `tests/`: no errors. (My config also took in `scripts/`, which the project's own tsconfig excludes; 7 old errors there, none in changed files.) |
| `node --import ./scripts/test-loader.mjs --test 'tests/**/*.test.ts'` | 321 tests, 312 pass, 9 fail. No assertion failure. All 9 are missing Linux binaries (see below). All 20 tests in `tests/studio-samples.test.ts` pass. |
| ESLint on the 16 changed `.ts`/`.tsx` files | Clean. |
| Probe scripts in /tmp (file-name parser, serve decision with fakes, slugs, geometry edge cases, export size arithmetic, 110 generated editor projects through the editor's `parseProjectFile`, font list from the real brush SVG) | Results quoted in the findings. |

Suites that could not load here (environment, not code): `calligraphy-ai-inngest`, `checkout-cart-studio`, `next-tracks-features`, `security-auth` (sharp for linux-x64 missing); `print-master-fonts`, `wysiwyg-regression`, the "QA End-to-End Contract" test (`@resvg/resvg-js-linux-x64-gnu` missing); `keepsake-admin-input`, `studio-ux-redesign` (every test in the file passes, then the file is failed by the Prisma engine built for macOS). Run the suite on the Mac before merging.

## Can the public image route expose a private object?

**No, not from anything a visitor can send.** Proof from the code:

1. The `[file]` segment must match `^([0-9a-f-]{36})\.(jpg|png|webp)$` and a strict lower-case UUID pattern, at most 48 characters (`catalogImages.ts` 30-35). Probed: `../<id>.webp`, `<id>.webp/..`, `..%2F<id>.webp`, upper case, `.svg`, trailing newline, query string, a blob URL and non-strings all return null, and the test confirms a malformed value reaches neither the database nor storage.
2. The id is looked up in the `CatalogImage` table only (`catalogImageStore.ts` 71-76). An id from `Design`, or an upload id from the custom-order tables, finds no row and gets 404.
3. The storage address is the row's `objectKey`; nothing from the request is ever used as a path.
4. The only code that creates `CatalogImage` rows is `recordImage` in "Save as sample", and it records the key that `UploadService.uploadImage(..., "catalog-images")` just returned. The only updates set `designId` or `deletedAt`. So every row points at a re-encoded sample under `catalog-images/`, never at a customer photo or proof.
5. The public gets bytes only if a design with status PUBLISHED and visibility PUBLIC lists exactly `/catalog-image/<id>.<ext>`. Drafts, unpublished (PAUSED/PRIVATE), archived designs and soft-deleted images are refused with the same 404; the blob is not even read. There is no design-delete action in the admin.

Two reservations. (a) The guarantee rests on the table's contents, not on the read: `readObject` would fetch any private Blob address a row held (SS-L1). (b) "Only while published" is true of the route but **not** of what visitors actually receive, because the pictures are shown through the Next image optimizer, which keeps its own copy (SS-H1).

Headers: content type comes from the stored row and is limited to jpeg/png/webp; `X-Content-Type-Options: nosniff` is set; no cookie is needed for a published image; 404s are `no-store`; an admin's draft preview is `private, no-store`. A storage error or missing table gives a plain 404 with only the error name logged.

## Findings

### Blocker

None.

### High

**SS-H1. An unpublished sample stays publicly visible, to new visitors too, for up to a year.**
`src/lib/catalog/catalogImages.ts:38` (`public, max-age=31536000, immutable`), used at `serveCatalogImage.ts:59`; shown with `next/image` in `src/components/catalog/DesignCard.tsx:19`, `src/app/design/[slug]/page.tsx:60`, `src/app/page.tsx:50`, cart and checkout.
The storefront does not request `/catalog-image/...` directly; it requests `/_next/image?url=%2Fcatalog-image%2F<id>.webp&w=...&q=75`. The optimizer stores its resized copy for `max(minimumCacheTTL, upstream max-age)` (`image-optimizer.js:1080`, `getMaxAge` at 847), which here is one year, and serves it from its cache without asking the route again. The plan's note "Unpublishing stops new requests at once" is therefore wrong: only direct requests to the route stop.
Scenario: the founder publishes a sample with a customer's wedding photo or a wrong verse, sees the mistake, unticks Published. The design page is gone, but anyone with the `/_next/image?...` address (from a shared page, a search engine's image index, browser history) still gets the picture for a year, and nothing in the admin can purge it.
Fix: (1) send `Cache-Control: public, max-age=300, must-revalidate` plus an `ETag` built from the stored `sha256`, and answer `If-None-Match` with 304; (2) render `/catalog-image/` sources with `unoptimized`, so every view passes the publication check (lowering the header alone is not enough: Next 16's default `minimumCacheTTL` is 4 hours); (3) to keep pages light without the optimizer, store a second, smaller rendition (about 1200 px) at save time. Correct the plan's as-built note either way. A `?v=` versioned address does not help: the old address stays cached, and in Next 16 a query string on a local image also needs `images.localPatterns`.

### Medium

**SS-M1. Titles the founder is likely to use cannot be saved, with a message about a field the Studio does not have.**
`src/lib/catalog/saveCatalogDesign.ts:93-98`, reached from `catalogImageStore.ts:165-178` with `slug: ""`.
Probed: a title with no Latin letters or digits ("福禄寿", "!!!") gives an empty slug; a long title whose 80th slug character is a hyphen (for example 28 five-letter words) gives a slug ending in "-". Both return "Enter a valid URL name." The Studio dialog has no URL-name field. Also, when a slug that is already 80 characters long clashes, the time suffix is cut off by `.slice(0, 80)`, the slug is unchanged, the insert hits the unique index, and the Studio answers "The sample could not be saved. Try again." every time. The same code path was in the catalog form before (there the clash is an unhandled error), so this is not a regression for the form; it is new for the Studio.
Fix: trim trailing hyphens after the cut, fall back to `sample-<short id>` when the slug is empty, and build the clash slug as `slug.slice(0, 80 - suffix.length - 1) + "-" + suffix`.

**SS-M2. Exported pictures are not the stated size; the layer files do not have the film's exact shape.**
`src/components/studio/sample/SampleStage.tsx:410-411`. The multiplier is `width / canvas.getWidth()` and fabric makes the output `canvas.height * multiplier` tall, where `canvas.height` is the on-screen height already rounded to whole pixels (line 184). Computed for the presets over the possible on-screen zooms: 100 × 150 mm should be 1110 × 1701 and comes out up to 11 px off in height in about 80% of window sizes; 150 × 200 up to 12 px; 200 × 150 up to 9 px. Only square pieces are exact. So the "Proof downloaded at W × H" message can be untrue, the dpi tag is slightly off, and a layer attached in the keepsake editor at the film's width is up to about 0.7% (around 1 mm on a 194 mm film) taller or shorter than the film, contrary to "sit exactly on the film".
Fix: pass the size explicitly, `toCanvasElement(m, { width: targetW / m, height: targetH / m })` with `m = targetW / (stage.width * zoom)`, and assert the blob's pixel size in the export.

**SS-M3. Portrait and square samples are cropped in the shop.**
`DesignCard.tsx:18-25`, `design/[slug]/page.tsx:57-70`, `page.tsx` hero: every catalog image is drawn `object-cover` in a 3:2 landscape box. A 100 × 150 mm sample is saved at 1306 × 2000; the box shows about 44% of its height, so lettering near the top or bottom is cut off on the card and on the design page. The old static images were all made 3:2. Not seen in a browser; this follows from the CSS.
Fix: `object-contain` on a paper ground for `/catalog-image/` sources (or for all), or let the design page use the image's own proportions (width and height are already stored in `CatalogImage`).

**SS-M4. The font check does not guarantee the real lettering.**
`SampleStage.tsx:94-101, 256-262`. It passes when any face of the named family has loaded. (a) A character the font does not contain (Chinese in a Vietnamese brush font, some Vietnamese marks in a Latin script font) is drawn by the browser in a system font and the export is allowed. (b) If `document.fonts.load` fails (line 213 swallows the error), the artwork is built and measured with a stand-in font; if the font arrives later the check passes but the layout was measured with the wrong font until the text next changes. (c) The seal's font ("Ma Shan Zheng") is always on the required list, even with the seal switched off (probed against the real SVG), so a failure of that one large font blocks every export.
Fix: check glyph coverage for the actual text (the keepsake editor has `coverage.ts`), rebuild the artwork on `document.fonts` `loadingdone`, and require the seal font only when the seal is on.

**SS-M5. Easy to make duplicates; no warning before losing work.**
`SampleStudio.tsx:251-311, 583-604`. After a successful "Save" the form stays filled and enabled; a second click creates a second design (slug with a time suffix). The "Open it in Catalog, Designs" and "see it in the shop" links open in the same tab and discard the stage (images live only in the browser). There is no autosave and no leave-page warning. Good points confirmed: "Save and start another" clears only after the server confirmed the save; a failed save keeps everything; an existing design can never be overwritten (the design id is always empty); the status is a draft unless `published` is exactly `true`.
Fix: after a save, disable Save until something on the stage or the title changes; open both links in a new tab; add a `beforeunload` warning while the stage holds images.

**SS-M6. A sample cannot be made without brush text, and a blank one can be published.**
`src/lib/calligraphy/ClientCalligraphyRenderer.ts:119` draws "Thi Bút" when the text is empty; "Save and start another" empties the text (`StudioWorkspace.tsx`, `onStartAnother`), so the next stage shows "Thi Bút" and it is saved into the picture unless replaced. "Remove image" works on images only. Conversely `canSave` checks only the title, so a stage with nothing but the placeholder can be published.
Fix: a "Hide brush text" switch for the sample stage; refuse to save while the text is the placeholder and there is no image.

### Low

- **SS-L1** `catalogImageStore.ts:93-95`: `readObject` reads whatever address the row holds. Add a check that the key is under `catalog-images/` (and has that prefix for the local store), so a wrongly written row can never serve a customer file.
- **SS-L2** `save-sample.ts:158-197`: the image is uploaded before the design rules run, so each refused save (bad product, bad slug, missing platform creator) uploads and deletes a blob; a new subcategory row is created even if the save then fails; a crash between the upload and the design insert leaves an unlisted blob and row with nothing to sweep them. None of these is ever served publicly. `attachImage` failures are swallowed, leaving `designId` null (harmless; serving does not use it). No code ever deletes a stored image when a sample is retired.
- **SS-L3** `catalogImageStore.ts:116-119` and `save-sample.ts:159`: an undecodable image is answered with 503 and a storage message; it should be 400. A test pins the 503.
- **SS-L4** `saveCatalogDesign.ts:71-77`: the server accepts any IN_HOUSE product, including inactive ones and the custom keepsake; only the dialog's list excludes them. Same as the old form.
- **SS-L5** Public route cost: each view of a published image is two queries (the `catalogImageUrls has` lookup has no index) and a full read of up to 4 MB from Blob into memory, with no ETag, no 304 and no rate limit; range requests are ignored (whole body returned). There is no `s-maxage`. Bounded, but add the ETag from SS-H1.
- **SS-L6** `StudioWorkspace.tsx` (the new `sampleArtworkSvg` memo, about lines 308-335) runs for the public Studio too: one extra SVG string is built on every text or style change. No visible change, no extra download, but not "unchanged" to the byte. Compute it only when `sampleAvailable`.
- **SS-L7** Keyboard: arrow keys, plus, minus and Delete work once something is selected, but an item can only be selected with a pointer; there is no keyboard way to pick an image.
- **SS-L8** `geometry.ts:17`: a 600 × 600 mm piece exports at 4794 × 4794 (23 megapixels), above the canvas limit of iPhone and iPad Safari. `SampleStage.tsx:31` limits an added picture by file size (40 MB) but not by pixels.
- **SS-L9** "Faith & Blessings" also appears at once as an occasion under Living on the public custom-request form (`src/app/custom/request/page.tsx:81`, validated in `request-form.ts:178`), because that form reads `DIVISIONS`, not the Category table. Probably wanted; say so in the plan.
- **SS-L10** If a published sample is unpublished while it sits in someone's cart or checkout, the thumbnail breaks (404). Cart and checkout thumbnails carry no "Concept render" label (already true for existing designs).
- **SS-L11** Stale comment: `catalogImageStore.ts:5` names `tests/studio-samples-schema.test.ts`, which does not exist (the check is in `tests/studio-samples.test.ts`).
- **SS-L12** The picture is compressed three times (browser JPEG, server WebP at quality 90, then the optimizer). Sending PNG when it fits, or storing the JPEG as sent after the decode check, would keep the brush edges cleaner.

## Checked and found sound

- **Admin upload route**: admin check first (404 on failure), then same-origin check, then the body is counted while read and stopped at 4 MB + 64 KB; first-bytes sniff; sharp re-encode with a 4096 × 4096 pixel limit; only the re-encoded bytes are stored, privately.
- **Atomicity**: a failed or throwing design save soft-deletes the row and removes the blob; the design and its related rows are one transaction. No state exists in which an image is public without a published design.
- **Catalog form**: old and new code compared line by line: same checks in the same order, same messages, same transaction, same redirect and revalidation. `requireAdmin()` is still the first line of the action.
- **Concept label**: Studio samples are always `CONCEPT_RENDER` (a literal in `save-sample.ts:185`; the request body cannot change it). The badge is drawn on the division cards, the design page (with a sentence under the images) and the home hero. The founder can still change the type to "Product photo" in the catalog form; that is his decision there.
- **Config**: no `images.localPatterns` is set, so local paths without a query string are allowed; CSP `img-src 'self'` covers the route; the proxy skips addresses ending in an image extension. Sitemap and Open Graph do not use design images. Old `/keepsakes/*.webp` paths go through unchanged code.
- **Admin gating**: the stage and toggle render only when `isAdmin && sampleCatalog`; `/create` pages pass `isAdmin={false}`; the builder is a lazy import, absent from the public bundle; the `useSyncExternalStore` hydration fix is untouched. Object URLs are revoked on remove, clear, failed load and unmount. Image limit is 3. The classic stage and the sample stage both draw the brush SVG with fabric; screen and export of the sample stage are the same canvas.
- **Geometry**: zero, negative, NaN and out-of-range sizes are refused by `pieceSizeProblem` before use; fit, cover, resize and clamp return finite values for huge and extreme-ratio images; Turn swaps the sides.
- **Hand-off**: 100 generated projects for valid pieces (sizes 20 to 600 mm, with and without images, hostile names) all pass the editor's `parseProjectFile`; the blocks name `studio-images-layer.png` and `studio-brush-layer.png`, the names the Studio downloads. With images the project holds 3 image blocks, the editor's maximum, so no further image can be added there.
- **Divisions**: slug `living-faith-blessings` follows the scheme; the seed upserts with `update: {}` (safe to re-run); no hard-coded subcategory or design counts found in the storefront, sitemap, tests or copy.
- **Migration 0006**: matches `schema.prisma` column for column, one new table, nothing else altered. Before it is applied, storefront pages do not touch the table; the image route answers 404 and "Save as sample" removes the blob and reports failure.
- **Tests**: no existing test file was changed. The new tests pin the pure rules well (input parsing, serve decision, undo order, project validity, schema match). The component tests are text matches on source files; they do not prove behaviour. Missing: cache lifetime after unpublish, slug edge cases, export pixel size, the `/create` pages in the admin-only check (it looks only at `src/app/studio/page.tsx`, which does not exist).

## Not verified

Nothing was seen in a browser. Unverified: dragging, corner handles, rotation, touch, how the brush SVG looks in fabric (letter spacing, stroke order), the downloads (a browser may ask before allowing three files at once), real font loading, real Blob storage, the optimizer on the host, memory at the largest size, and how the picture looks in the shop.

## Hand test for the founder

1. Run the four steps under "What the founder must do" in the plan. Open Admin, Studio. The "Sample builder (images)" button should be selected.
2. Type a short verse. Click "Add image" and choose two photos. Drag one, pull a corner, press "Rotate", press "Back" and "Forward". Click an image and try the arrow keys.
3. Open "Piece size", choose "Medium portrait", then "Turn". Nothing should jump off the stage.
4. "Download proof PNG". Open the file: the lettering must be the brush font, not a plain one. Check the file's pixel size against the message (see SS-M2).
5. "Layers for the editor". Three files should arrive. In the Keepsake Editor open the `.keepsake.json` file, then attach the two PNGs to the blocks with the same names. They should cover the film.
6. "Save as sample": title "Test blessing", Living, Faith & Blessings, one product, leave "Publish" unticked, Save. Open Catalog, Designs in a **new tab**: the design is there as a draft, type "Concept render".
7. In a private window open `/living`: the draft must not appear. Copy the image path from the design form and open it in the private window: "Not found".
8. Tick Published in the catalog form and save. In the private window the card appears under Living with the "Concept render" badge; open it and check the badge and the sentence under the picture. Check whether the picture is cropped (SS-M3).
9. Untick Published and save. In the private window reload the division page: the card is gone. Then reload the picture's own address from step 8 (right-click the picture, open in new tab, before unpublishing): today it will still show (SS-H1). After the fix it must say "Not found" within a few minutes.
10. Try a title in Chinese characters only, and click Save twice on one sample (SS-M1, SS-M5).

## Resolution (2026-11-27)

| Finding | Action |
| --- | --- |
| SS-H1 | Fixed. Catalog images bypass the image optimizer, are cached for five minutes with ETag and 304, and use a versioned address. A browser that already holds a picture can show it for up to five more minutes after unpublishing |
| SS-M1 to SS-M6 | Fixed |
| SS-L1 to L8, L10, L11 | Fixed |
| SS-L9 | No change: the public request form lists every subcategory from the shared list, so Faith & Blessings appears there like the other Living ones |
| SS-L12 | Partly fixed |

Migration 0006 was edited in place (never applied): `CatalogImage` gained size columns, `saveKey` and one index. After the fixes: type check and lint clean; no assertion failures; eight older suites cannot load in the review environment. Nothing visual has been verified. The fixes have not had a second independent review.
