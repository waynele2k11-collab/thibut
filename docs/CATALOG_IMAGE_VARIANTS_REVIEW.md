# Review: catalog image variants and print originals (commit d27ed5b)

Reviewed `git diff 738f94b d27ed5b` on `feat/studio-samples`, read-only, 2026-11-27. Method: reading the code and Next 16.3.0's own sources and docs in `node_modules/next/dist`, a type check, the test suite, eslint, and probe scripts with fakes. No database, storage, network, browser or build was used. `sharp` cannot load in the review environment, so no code that decodes or encodes a picture was executed (see "Not verified").

## Verdict

No blocker and no high finding. The two questions asked:

**(a) Is any private object reachable publicly? No, from the code.**
The public route can read a storage address in exactly two places, and both pass `isCatalogImageObjectKey` (path must start with `catalog-images/`):
- `serveCatalogImageDeps.readObject` (`catalogImageStore.ts:524-529`), given either `image.objectKey` (checked again at `serveCatalogImage.ts:102`) or a variant row that passed `usableVariant` (`serveCatalogImage.ts:75-82`: kind must be DISPLAY or THUMBNAIL for the width asked, `bucket` must equal the width, key must be in `catalog-images/`);
- the source read in `makeVariantRow` (`catalogImageStore.ts:278-281`), same folder check.

Print originals are in `catalog-originals/`, upload pieces in `catalog-original-parts/`, customer photos, references and proofs in `custom-request-photos/`, `custom-request-references/`, `custom-request-proofs/` (`custom-orders/runtime.ts:32-33`). Probed: a variant row of kind ORIGINAL, a DISPLAY row pointing at an original or a proof, a wrong bucket, `..` and `%2e%2e` paths, and a CatalogImage row pointing at an original are all refused or fall back to the stored display picture; none reads outside `catalog-images/`. No query value, width or file name selects a row other than by image id. The publish check (`serveCatalogImage.ts:106-107`) runs before any variant lookup, generation, 304 or read, for every width; an unpublished image made no variant or read call in the probe. Proofs on `/r/<token>` are still behind `customerProofFile` (token, `sentAt`, not deleted) before any bytes are read.
Two reservations: IV-M2 (the image optimizer endpoint can still hold a copy of a published picture for 4 hours after unpublishing) and the fallback, which sends the stored picture itself, up to 4096 px and 4 MB, not "2000 px" as the comment says (IV-M3). Neither exposes an original, a draft or a customer file.

**(b) Can an anonymous visitor cause unbounded work or storage? Storage: no. Work: bounded in normal running, not bounded well when a display file cannot be made (IV-M3).**
Storage: at most four files per published picture (240, 480, 960, 1600), settled by the unique index `(imageId, kind, bucket)`; a losing instance deletes its file. Nothing is stored for proofs. Work: generation happens only after the publish check, only for the four widths, once per picture and width per server process; then the row is found and no sharp work is done. Across N instances each may generate once (N × 4 at worst per picture). The per-IP limit (1200 per 10 minutes) is applied before any lookup.

## Findings

### Blocker

None.

### High

None.

### Medium

**IV-M1. If migration 0007 is not applied (or the Prisma client is not regenerated), every stored catalog picture answers 404.**
`src/lib/catalog/serveCatalogImage.ts:113` calls `deps.findVariant` with no catch; only `makeVariant` is caught (line 115). A missing table (or missing `prisma.catalogImageVariant`) throws, and `src/app/catalog-image/[file]/route.ts:69-72` turns that into "Not found". Probed with a throwing `findVariant`: the call rejects and nothing is read. Before this commit the same picture was served. Pages do not crash (they do not touch the table), but home, division, design, cart and checkout show broken or placeholder pictures for every Studio sample until the migration runs. Save-as-sample itself still succeeds (`ensureCatalogImageVariants` never throws); the print original upload then fails with 503 and the Studio says so.
Fix: catch a failed `findVariant` like `makeVariant` and fall through to the stored picture; state in the deploy notes that 0007 goes first.

**IV-M2. The image optimizer still accepts `/catalog-image/...`, so SS-H1 is closed in the components but not at the endpoint.**
`next.config.ts` sets no `images.localPatterns`; `node_modules/next/dist/shared/lib/match-local-pattern.js` then allows every local path, query string included, and `image-optimizer.js:1080` keeps the result for `max(minimumCacheTTL 14400 s, upstream 300 s)` = 4 hours. Anyone can request `/_next/image?url=%2Fcatalog-image%2F<file>&w=640&q=75` while a sample is published; that address keeps answering for up to 4 hours after it is unpublished, without passing the publish check. The optimizer's internal request carries no cookies, so drafts are not exposed. Present since 738f94b, not introduced here; the pages themselves no longer use the optimizer for stored pictures (the `loader` prop replaces `unoptimized`, and `get-img-props.js` uses the loader's address as is), so SS-H1 did not regress in the rendering code. Behaviour of the host's optimizer was not tested.
Fix: add `images.localPatterns` listing only the folders that should be optimised (for example `/keepsakes/**` and the other static picture folders), so `/catalog-image/**` is refused.

**IV-M3. When a display file cannot be made or stored, every request repeats the work and gets the full stored picture.**
`serveCatalogImage.ts:113-116, 129-138`; `catalogImageStore.ts:274-313`. A failure is not remembered. If sharp fails, the private store refuses writes, or the row insert fails, each anonymous request for a published picture does: one blob read (up to 4 MB), one decode (limit 4096 × 4096) and encode, possibly one blob write and delete, then a second read of the stored picture, which is sent whole. The stored picture is up to 4096 px a side and 4 MB (`save-sample.ts:14,18`), not "2000 pixels at most" as lines 129-131 say. The only brake is the per-IP limit of 1200 per 10 minutes. Also, a row that exists but is unusable is returned by the `existing` check (`catalogImageStore.ts:276-277`) and is never repaired, so that width falls back forever.
Fix: remember a failure per picture and width for a few minutes (in memory is enough), cap concurrent generations per process, correct the comment, and consider answering 404 or the 1600 file instead of the stored picture.

**IV-M4. Any administrator can replace the print original of any picture at any time; the upload is not tied to the save that created it.**
`src/lib/catalog/printOriginal.ts:155-156, 189-190`; `catalogImageStore.ts:426-451`. The only conditions are: signed-in admin, same origin, the image id exists and is not deleted. There is no link to the save key, no time window, and `recordOriginal` silently deletes the earlier original. The content checks are PNG, pixel limits and shape within 2 % (`sameShape`); nothing checks that it is the same picture, and there is no minimum size (a 100 × 65 PNG is accepted as the "print original" of a 2000 × 1300 sample). With a single admin role this is an integrity risk, not a privilege one: a stale Studio tab, a retry, or a second admin can overwrite a good print file with a different or smaller one, with no trace.
Fix: accept an original only while the image has none, or only with a one-time upload ticket returned by the save route (bound to image id, expiring in minutes); refuse an original smaller than the stored picture; log who replaced what.

### Low

- **IV-L1** `printOriginal.ts:148-152`: the comment is wrong. Probed: 16 full pieces (56,000,000 bytes) are all accepted and stored; the 48 MiB cap is applied only in `completeOriginal` (lines 196-200), which then discards them. Bounded (admin only, 56 MB, removed at complete or by the sweep). Fix: refuse `of > 15`, or a piece whose `part * 3.5 MB + size` passes the cap.
- **IV-L2** `printOriginal.ts:143-152`: `of` is not remembered between pieces. Probed: piece 0 "of 1", piece 1 "of 2", piece 2 "of 3", each small, are accepted and joined. Harmless (the join uses recorded sizes and the result is validated), but the "every piece but the last is full" rule does not hold.
- **IV-L3** `catalogImageStore.ts:370-398` and `426-451`: delete-then-create without a transaction. If the create fails after the delete, the earlier original's row is gone, its file stays in `catalog-originals/` with no row (never swept), and the picture has no print original. Two uploads for one picture at once delete each other's pieces (probed: the first then gets 409). Use `prisma.$transaction`, and return the old addresses even on failure.
- **IV-L4** `printOriginal.ts:192-195`: `complete` is not repeatable. Probed: a second call after success answers 409 "Part of the print file did not arrive", although the original is stored. If the first answer is lost, the Studio reports a failure that did not happen.
- **IV-L5** Clean-up without a foreign key. (1) Abandoned pieces are removed only by `sweepStaleOriginalParts`, which runs only when the Admin Studio page opens (`studio/page.tsx:14`), 40 at a time. (2) It removes any piece older than one hour by creation time, including one of an upload still running. (3) A sized file written to storage whose row insert never happens (process stopped between `catalogImageStore.ts:290` and `293`) is left in `catalog-images/` with no row. (4) The orphan sweep covers only `designId: null`; a picture taken off its design in the catalog form keeps its row, four sized files and its original (up to 48 MB) for good, and the original stays downloadable by id. (5) Unpublishing removes nothing, which is right; the files simply stop being served.
- **IV-L6** Single-flight is per process (`singleFlight.ts`), as its comment says. On the host, N instances may each decode and encode the same width once; the unique index settles it. A first visit to a page of older samples can start a dozen decodes at once in one process; there is no concurrency cap.
- **IV-L7** `CatalogPicture.tsx:38`, `CatalogThumb.tsx:41`: correct for this Next version (a function `loader` needs a Client Component; both files are). No width outside the whitelist can be produced: probed all 16 default `imageSizes` and `deviceSizes`, the loader returns only `w=240/480/960/1600`, so nothing 404s. But the `srcset` then lists 4 addresses under up to 16 width labels that do not match the files (the "640w" entry is the 960 file, "3840w" is the 1600 file). Effects: a phone at `100vw` is never offered the 480 file; cart and checkout rows (`sizes="80px"`, `"128px"`) get the 480 file, not the thumbnail, on any screen of density 2 or more. Fix: the size lists in `next.config.ts` apply to every picture and cannot be set per image, so either build the `srcset` by hand for stored pictures (a plain `<img>` with four true entries) or accept this and correct the comments.
- **IV-L8** `CatalogPicture.tsx`, callers: `priority` is deprecated in Next 16 in favour of `preload` (`docs/01-app/03-api-reference/02-components/image.md:291-293`). Already used before this commit.
- **IV-L9** `original/route.ts:100-114`: the whole-file download (no `?part`) reads up to 48 MB into memory and cannot pass the host's 4.5 MB answer limit; the button never uses it. Remove it or restrict it to development.
- **IV-L10** `proofDisplay.ts`: the copy is kept per process (12 entries, 5 minutes). A view that misses it costs a blob read (up to 12 MB) plus a decode of up to 4096 × 4096 and an encode; a file sharp cannot decode is tried again on every view. All of it happens after the token check and the existing limit of 300 per hour per IP, so it is not reachable anonymously. An animated proof becomes a still picture. No test covers this file or the changed route.
- **IV-L11** `catalogImages.ts:123-138, 235-250`: the folder checks do not look at the host (`https://evil.com/catalog-images/a.webp` passes); only the store's own host check stops it. Two copies of the same function. Addresses come only from rows the server wrote, so no path was found to exploit it.
- **IV-L12** Tests: the whitelist, the unreachable original, the publish check per width, piece bounds and the admin guard order are pinned. Not pinned: IV-M1 (table missing), the total-size cap across pieces (IV-L1), a varying `of` (IV-L2), a replayed `complete`, the rate limit on the image route, the proof copy. Route and component tests are text matches on source files. One existing assertion was loosened as required by the feature (`studio-samples.test.ts`: the image route may now read `searchParams` exactly once); nothing else was weakened.

## Checked and found sound

- **Width parser** (`parseCatalogWidth`): 26 hostile values probed (empty, spaces, `480.0`, `0480`, `+480`, `4.8e2`, hex, lists, full-width and Arabic digits, newline, 481, 2000). Only the four exact strings pass; absent means 1600. A bad width is 404 before the rate limiter and the database. Extra query parameters are ignored; responses carry no `s-maxage`, so there is no shared-cache key to multiply.
- **Lookup**: still by id from the file name only; hash, size and extension must match the row; file names with a trailing slash, `%00`, leading zeros, upper case, `..` or `.svg` are refused.
- **ETag, 304, cache**: the tag is the sent file's own hash; 304 is answered only after the publish check and only for public pictures; `public, max-age=300, must-revalidate` for public, `private, no-store` for an admin's draft; 404 and 429 are `no-store`.
- **Upload routes**: `assertAdminApi()` is the first statement of GET and both POSTs, then same-origin, then the body is counted while read (3.5 MB a piece, 2 KB for `complete`). Probed bounds: `of` 0, 17, 1e9; `part` negative, fractional, NaN, string, equal to `of`; empty, oversize, non-PNG first piece; unknown image; bad upload key or dpi. All refused with the right status. Pieces are joined in index order from recorded sizes; a missing or misnumbered piece is 409.
- **After joining**: PNG signature, then `pngOriginal` (format must be png, side at most 5000, at most 12.5 megapixels, `limitInputPixels` set on both decodes, re-encoded from pixels, dpi written), then the same limits again on the result, then shape. A failure at any step leaves the sample and its display files as they were.
- **Download**: guard first; 404 for everyone else; `private, no-store`, `nosniff`, `noindex`; pieces are `application/octet-stream`; the whole-file answer is `attachment`. File name probed with quotes, path parts, CR/LF and non-Latin text: only `a-z0-9-`, fixed prefix and extension.
- **Rendering**: home hero, design cards (division pages), design page, cart and checkout use `CatalogPicture` or `CatalogThumb`. The Concept render badge and sentence are untouched. `CatalogThumb` still shows its placeholder on a 404. `/keepsakes/*.webp` paths get no loader and go through the optimizer as before. All pictures use `fill` inside a box with a fixed aspect, so no layout shift. CSP `img-src 'self'` covers the route. There is no search page, Open Graph image or admin list that draws catalog pictures; the admin designs page only gained the download button.
- **Proof route**: token and proof checks, the rate limit and the `private, no-store`, `no-referrer`, `noindex` headers are unchanged; the admin's own download path is not touched by this commit.
- **Migration 0007**: one new table, three indexes, nothing altered; matches `schema.prisma` column for column; safe after 0006 with or without rows. The hand-typed query shapes match the model.
- **Type check** (`tsc`, `.next` excluded): clean. **eslint** on the 24 changed TypeScript files: clean.

## Test run

`node --import ./scripts/test-loader.mjs --test` per file, 27 files: 18 pass in full, 334 subtests passed, no assertion failed anywhere. The 9 failing suites, each read:

| Suite | Cause | Kind |
| --- | --- | --- |
| `calligraphy-ai-inngest` | `Could not load the "sharp" module using the linux-x64 runtime` | missing native binary; 0 subtests ran |
| `checkout-cart-studio` | same sharp message | missing native binary; 0 ran |
| `print-master-fonts` | same sharp message | missing native binary; 0 ran |
| `security-auth` | same sharp message | missing native binary; 0 ran |
| `wysiwyg-regression` | `Cannot find module '@resvg/resvg-js-linux-x64-gnu'` | missing native binary; 0 ran |
| `qa-audit-verification` | same resvg message, in one subtest; 2 others pass | missing native binary |
| `keepsake-admin-input` | Prisma: client generated for "darwin", engine for "debian-openssl-3.0.x" not found (raised after the tests ended); 5 of 5 subtests pass | missing native binary |
| `next-tracks-features` | same Prisma message; 3 of 3 pass | missing native binary |
| `studio-ux-redesign` | same Prisma message; 6 of 6 pass | missing native binary |

None is an assertion failure. For the five suites where nothing ran, their assertions are unconfirmed here; run them on the developer's machine.

## Not verified

- Anything sharp does: that a PNG whose header lies about its size, a truncated or interlaced file, an animated PNG, a 16-bit file or a decompression bomb is refused or handled as the code intends; memory at 12 megapixels; the quality of the WebP files.
- Real Blob storage: private reads with a `Range` header (the code has a fallback that fetches the whole file per piece), write failures, delete.
- The host: its image optimizer (IV-M2), instance counts, the 4.5 MB limits, function memory and time for `complete` (joined file, decoded pixels and the re-encoded file are all in memory together).
- A browser: which file each screen really picks, the Studio's upload and progress, the download button.
- A database: migration 0007 applied to real data; unique-index races.

## Hand tests

1. Apply 0007 on a copy, deploy, open `/living`: pictures load. On a second copy without 0007: note what the shop shows (IV-M1).
2. In a private window open a published sample's address with `?w=240`, `480`, `960`, `1600`, none: five pictures, WebP. With `?w=500`, `?w=`, `?w=480&w=960`: "Not found" for the first two, the 480 file for the third.
3. Unpublish it. Reload each address: "Not found" at once in a private window. Then open `/_next/image?url=%2Fcatalog-image%2F<file>&w=640&q=75` (opened once before unpublishing): note whether it still shows (IV-M2).
4. Signed out, request `/api/admin/catalog-images/<id>/original?info=1`, `?part=0`, and POST a piece: "Not found" each time.
5. Save a sample at the largest size; confirm the message names the print file's pixels and dpi; "Download for print" from the Studio and from the designs page; open the file and check size, dpi and that it is lossless.
6. Save, then cut the connection during the upload: the sample must be saved and the message must say the print file was not stored. Open the Studio an hour later and check the pieces are gone from storage.
7. Open an older sample (saved before this change) in the shop: pictures appear on first view; in storage, four new files and no more after ten reloads from two browsers.
8. On a phone and a laptop, check in the network panel which width the home hero, a card, the design page and a cart row load (IV-L7).
9. Open a customer link with a proof: WebP, at most 1600 px wide, `Cache-Control: private, no-store`; with a wrong token or a proof not yet sent: 404. In admin, the proof download is still the uploaded file.

## Resolution (2026-11-27)

| Finding | Action |
| --- | --- |
| IV-M1 to IV-M4 | Fixed. Where M1 and M3 meet: if the variant table is missing, a published picture is served from the stored file (about 2000 px), which is above the 1600 px cap; applying migration 0007 removes that case |
| IV-L1 to L4, L7 to L12 | Fixed |
| IV-L5 | Partly fixed: foreign key with cascade, and the sweep covers unlisted pictures and stale upload pieces. A stored file with no database row is still not found |
| IV-L6 | Open, documented |

Migration 0007 was edited in place (never applied). After the fixes: type check and lint clean; 341 tests pass with no assertion failures; eight older suites cannot load in the review environment. The image library could not load there either, so no resize or encode code has been executed. The fixes have not had a second independent review.
