# Review: English and Vietnamese versions, phase L1 (commit bcd09ba)

**Verdict: approve with fixes.** Fix LV-M1 and LV-M2 before merge; the rest can follow.

Reviewed read-only against parent 95b2e86. `npx tsc --noEmit` is clean and
`tests/language-versions.test.ts` passes (19 of 19). Nothing was run in a browser, in a
production build or on Vercel; findings come from reading the code, from calling the real
`proxy()` with crafted requests, and from compiling the real matcher list with Next's own
matcher code (`getMiddlewareMatchers` / `getMiddlewareRouteMatcher`).

## Findings

| Id | Severity | File:line | What is wrong | Failing scenario | Suggested fix |
|---|---|---|---|---|---|
| LV-M1 | Medium (security rule broken, no sign-in bypass) | `src/i18n/locale.ts:45-52, 134-141`; `src/proxy.ts:22, 50-52` | `decideProxy` compares the raw, still percent-encoded path with the area list. `request.nextUrl.pathname` keeps `%61` as written, so an encoded first segment is not recognised as admin or API and is rewritten. Next's production router then also tries the decoded path when it looks for a page (`node_modules/next/dist/server/lib/router-utils/filesystem.js:488-491`, `items.has(curDecodedItemPath)`, skipped in dev only). | `GET /vi/%61dm/admin`: `proxy()` answers a rewrite to `/%61dm/admin` (measured), not 404. Under `next start` this resolves to the admin page, drawn with the language mark "vi" and the `thibut_locale` cookie set, at a second address. The `X-Robots-Tag` rule for `/adm/admin/:path*` in `next.config.ts` does not match that address. Same for `/vi/%61pi/<route>` reaching a route handler with a fixed address. Admin sign-in is still checked in each page and action, so this is not an access bypass. Dynamic routes (`/r/[token]`, `/catalog-image/...`) are matched on the encoded path and are not reached this way. | In `decideProxy`, decode the path once before the area test (`decodeURIComponent` in a try; a path that fails to decode is `notFound`), and answer `notFound` when the decoded path is in an area or starts with `/vi/`. Simpler and stricter: refuse any `/vi/...` path whose first segment contains `%`. Add test cases `/vi/%61dm/admin`, `/vi/%61pi/x`, `/vi/%72/abc`, `/vi/%76i/x`, `/vi/adm%2Fadmin`. |
| LV-M2 | Medium (behaviour) | `src/components/layout/LanguageSwitch.tsx:38-52`; `src/i18n/locale.ts:93-97`; `src/components/layout/Header.tsx:53` | The header (with the globe) is drawn on every page, including admin and `/r/<token>`. For those paths `switchHref` returns the same address with target language "vi" (measured: `switchHref("/r/abc")` gives `{ locale: "vi", href: "/r/abc" }`). | A customer on their private page `/r/<token>` presses "Tiếng Việt": the cookie becomes `vi`, the same English page reloads, and the globe still says "Tiếng Việt". Same on every admin page. `LanguageSuggestion` has the same result if the visitor moves to such a page while the line is open. | Do not draw the switch (and the suggestion link) when `isUnprefixedArea(stripLocale(pathname).path)` is true, or have `switchHref` return `null` for those paths. Add a test. |
| LV-L1 | Low | `src/proxy.ts:22-52`; matcher `src/proxy.ts:78-79` | Any other path under `/vi` is rewritten, including files and metadata routes. | `/vi/thibut-logo.png`, `/vi/favicon.ico`, `/vi/robots.txt` and `/vi/sitemap.xml` answer with the root file (measured: `/vi/a.png` rewrites to `/a.png`). Harmless duplicates, but they are second addresses nobody intended. | In `decideProxy`, answer `notFound` for `/vi/robots.txt`, `/vi/sitemap.xml`, `/vi/favicon.ico` and for a last segment with a file extension from the matcher's list. |
| LV-L2 | Low | `src/proxy.ts:24-31` | The 404 and 307 answers are built without `withSecurityHeaders`, so they carry no CSP or reporting headers (measured). HSTS, nosniff and frame headers still come from `next.config.ts`. The 404 has an empty body, not the shop's not-found page. | `/vi/adm/admin` shows the browser's blank error page. No exploit: the body is empty. | Acceptable as it is. If a friendlier page is wanted, rewrite to a path that does not exist, marked "vi", so `not-found.tsx` draws. |
| LV-L3 | Low (SEO) | `src/app/page.tsx:13-23`; `src/app/layout.tsx:30-38` | The home page's `generateMetadata` sets title, description and alternates but not `openGraph`, so `/vi` inherits `og:locale en_US`, `og:url https://thibut.com` and the English `og:title` / `og:description`. | A `/vi` link shared in Zalo or Facebook shows the English card and points at the English address. | Return `openGraph` from the home page: `locale: "vi_VN"`, `url: "/vi"`, translated title and description, `alternateLocale`. |
| LV-L4 | Low (tests) | `tests/language-versions.test.ts:122-133, 203-217` | The tests do call the real `proxy` and `decideProxy` (no copy), which is good. Two gaps: no encoded-path case (LV-M1), and the matcher test only compares the list with itself as written; it does not prove that Next matches what the comment says. | A later edit to the matcher source string that breaks forged-header handling on prefetches would still pass. | Add the LV-M1 cases. Optionally compile `config.matcher` with Next's matcher functions and assert: prefetch of `/` not matched; prefetch of `/` with `x-thibut-locale` matched; prefetch of `/vi/a` matched; `/vietnam` prefetch not matched. I ran exactly this by hand and all came out as intended. |
| LV-L5 | Low (a11y) | `src/components/layout/LanguageSuggestion.tsx:33-55`; `LanguageSwitch.tsx:45-46` | The suggestion line is a bare `div` before the header with no name; when it is dismissed the focused button is removed and focus falls to the page body. The globe has `title` equal to `aria-label`, which some screen readers read twice. | Keyboard user presses the close button: the next Tab starts from the top of the document. | Wrap the line in `<aside aria-label="Ngôn ngữ">` (or `role="region"`), move focus to the header's first link on dismiss, drop `title` on the globe. |
| LV-L6 | Low (tidiness) | `src/i18n/en.ts:14`; `src/lib/catalog/categoryRules.ts:23` | `en.language.dismiss` is never read (the suggestion line always uses the Vietnamese dictionary). `vi` is not in `RESERVED_SEGMENTS`, although the list exists so an address never reads like another page. | None today: divisions are fixed and a category lives under a division. | Keep the key (the type needs it) but say so in a comment; add `"vi"` to the reserved list. |

## Questions (not verified, or for the founder)

- **Q1, Vercel and LV-M1.** I verified the decoded-path lookup in Next's own server
  (`next start`). I could not verify whether Vercel's router resolves `/%61dm/admin` to the
  admin page. Fix LV-M1 either way; it costs three lines.
- **Q2, mixed language after sending a form under `/vi`.** `submitCustomRequestAction` and the
  Personalize action call `redirect("/custom/request/received")` (English address; the plan
  lists this). That is a soft navigation, and the root layout is not drawn again, so I expect
  the header to stay Vietnamese while the address is English, and the globe (which reads the
  address, `LanguageSwitch.tsx:30-38`) to offer "Tiếng Việt" on a Vietnamese header. The
  receipt cookie itself is fine: its path is the English address and the browser lands there.
  Please check by hand. If confirmed, let the globe read `useLocale()` instead of the address.
- **Q3, future caching.** Every page is dynamic today because the root layout already awaited
  `connection()` before this commit, so this commit made nothing dynamic that was static, and
  an English page cannot be served from a cache for `/vi`. If a page is ever made static or
  cached, `/x` and `/vi/x` are the same route to Next and would share one cached answer.
  Worth one sentence in the plan for L2.
- **Q4, Vietnamese wording (founder).** None of these is a defect:
  - `home.step2Body`: "họa sĩ" (painter) for "designer"; "nhà thiết kế" is the closer word.
    "từng dấu chữ" (every tone mark) for "every spelling" is narrower; "từng chữ, từng dấu"?
  - `home.step3Body`: the English limits the promise to custom artwork ("Only approved custom
    artwork is produced"); the Vietnamese says "Chỉ khi bạn duyệt, chúng tôi mới sản xuất",
    which can be read as covering ready-made designs too.
  - `footer.rights`: "Giữ mọi quyền." The usual wording is "Bảo lưu mọi quyền."
  - `card.conceptRender`: "Ảnh minh họa" is natural and does say "not the real item", but it
    is weaker than "concept render" (rule APR-009). Already flagged in the text document.
  - "bạn" on the home page and "quý khách" on the error pages: already flagged.
  - `globalError.body`: the English says "return to the gallery", the Vietnamese says "trở về
    trang chủ". The Vietnamese is right (the button goes home); the English is the stale one.

## Checked and found correct

- **Forged language header.** The proxy overwrites `x-thibut-locale` and removes a forged
  `x-thibut-suggest-vi` on every request it handles (tests, and `headers.ts:75-79`). With
  Next's compiled matcher: a normal request is handled; a prefetch of an English address
  without the header is skipped (reads as English); a prefetch, an RSC request, a static-file
  path or `/_next/static/...` carrying either header is handled. An empty header value is not
  matched, and reads as English anyway. Server-action POSTs go through the first rule.
- **Path tricks** (real `proxy()`): `/vi/adm`, `/vi/adm/`, `/vi/./adm/admin`, `/vi/%2e/adm`,
  `/vi/api/...`, `/vi/_next/...`, `/vi/catalog-image/...`, `/vi/vi/...` answer 404; `/vi/r/...`
  answers 307 to the same host; `/VI/adm`, `/vietnam`, `/vi.png`, `/vi;x/adm` are English
  addresses; `/vi/` and `/vi?x` are the Vietnamese home page; `/vi//adm/admin` is redirected
  by Next (308, repeated slashes) before the proxy runs, and then answers 404.
- **Redirects and query string.** The only redirect built from the request keeps the request's
  own host and path (`/vi/r//evil.com/x` goes to `https://thibut.com/r//evil.com/x`). The
  switch's query string is re-encoded by `URLSearchParams`, capped at 512 characters, and is
  only ever a relative `href`.
- **Security headers on rewritten pages**: CSP with nonce, Report-To, HSTS all present, the
  same function as before.
- **Cookie**: `Path=/`, one year, `SameSite=Lax`, `Secure` in production, readable by script
  on purpose, holds "en" or "vi" only, never read to redirect.
- **Link**: external, `//host`, `mailto:`, `tel:`, `#hash`, relative and empty hrefs are left
  alone; an already prefixed path is not prefixed twice; admin, API and `/r` hrefs are never
  prefixed; object hrefs pass through (none exist in customer pages). Active navigation and
  the footer rule strip `/vi` first.
- **Not-found, error, global-error**: `not-found.tsx` reads the header on the server;
  `error.tsx` uses the provider; `global-error.tsx` reads the address and uses plain
  `next/link`. No server header is read in a client file.
- **Search engines**: home `canonical` and `hreflang` (en, vi, x-default) resolve to absolute
  URLs through `metadataBase` and are reciprocal. The sitemap keeps every English entry and
  adds one `/vi` entry. Untranslated pages under `/vi` keep their English `canonical`; pages
  with none inherit `/` as before this commit.
- **`tests/frontend-design-a11y.test.ts`**: the two changed assertions were replaced by
  equivalent ones (the sentence is now asserted in both dictionaries), not weakened.
- **Dictionaries**: same keys, same `{marks}`, no English sentence in `vi.ts`, tone marks
  present and precomposed, text document matches `vi.ts`.
