# Thi Bút: security audit, 15 Dec 2026

Read-only audit of the whole application. No source file was changed; this document is the only file written.

- **Commit audited:** `493f8d6` on `feat/design-help` ("Uploaded designs: fixes after review"). Working tree: `.gitignore` has one uncommitted line (adds `.env.neon`); `.claude/settings.local.json` is untracked.
- **Compared with:** `origin/main` at `52391dc` (merge of pull request 2, 30 Nov 2026) and the local `main` at `fd59ba4` (17 Aug 2026).
- **Method:** every `route.ts` (39), every `"use server"` file (17), every server-side `fetch(`, every `process.env` read, the four `.env*` files (names and lengths only), and the full git history of all branches were enumerated and checked. The earlier `docs/*_REVIEW.md` findings were read and are not repeated unless still open. Nothing was run against a database, Vercel, GitHub or any outside service; `npm audit` could not run (no network).
- **Secrets:** no secret value appears in this document.

## Verdict

The code itself is in better shape than most shops this size: admin sign-in, the private order link, uploads, the payment webhook and the security headers are carefully built and I found no way for an outsider to read another customer's photos or orders or to get into admin. The real risks are around the code, not in it. First, the Mac's `.env` holds **live** Stripe keys (secret, publishable and webhook secret) and a Resend key, although the hand-off note says Stripe and Resend are "not yet set"; local development therefore runs against real money, and those keys sit in a folder that chat tools and screenshots have already leaked from. Second, the old Studio's public AI endpoints are still live behind the page redirects and anyone on the internet can make them spend the Gemini, OpenAI and fal credit, while the rate limiter that is supposed to hold them back keeps its counts in memory and does little on Vercel unless Upstash is configured. Third, three credentials known to be exposed (Gemini key, admin authenticator and recovery codes, the Printful key in git history) are still listed as open. Fourth, `origin/main` is not "old marketplace code": it was updated on 30 Nov and already contains admin sign-in, custom orders and all the legacy endpoints, so most of what is described here is what production deploys today. None of this is a reason to stop; all of it should be done before the first real customer.

## Do these first

1. Roll (replace) the live Stripe secret key and webhook secret in the Stripe dashboard, remove them from `.env` on the Mac, and use test keys (`sk_test_…`) for all local work.
2. Replace the Gemini key, reset the admin authenticator and recovery codes (`scripts/create-admin.ts --reset-authenticator`), revoke the Printful key, and also rotate the OpenAI, fal and Resend keys and the Neon database password, because they share the same `.env` files.
3. Switch off the legacy public AI and upload endpoints (`/api/personalization/*`, `/api/backgrounds/generate`, `/api/uploads/background` POST) by returning 404 unless a signed-in admin calls them, until the Studio returns.
4. Create an Upstash Redis database and set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` in Vercel for production and preview, so rate limits are actually shared between server instances.
5. Confirm in GitHub that the repository is private, and in Vercel which commit production runs, which database each of production, preview and the Mac uses, and that preview deployments are protected by Vercel Authentication.
6. Set spending caps and alerts at Google AI, OpenAI and fal, and a low monthly limit on each key.
7. Before launch, make the photo clean-up automatic (a daily job) instead of a button, and write down how a customer's data is deleted on request.

## Findings

Severity is for a one-person shop that is not yet taking orders. The last column of each row says what changes on launch day or on the day Stripe keys reach Vercel.

### Critical

None found. No finding lets an outsider read private customer data, take over admin, or move money by sending requests to the site.

### High

| Id | Where | What is wrong | How it could be exploited | Fix | Becomes urgent |
|---|---|---|---|---|---|
| SEC-H1 | `.env` on the Mac (ignored by git, never committed): `STRIPE_SECRET_KEY` starts `sk_l…`, `STRIPE_PUBLISHABLE_KEY` starts `pk_l…`, `STRIPE_WEBHOOK_SECRET` starts `whse…`, `RESEND_API_KEY` starts `re_…`; also OpenAI, Gemini, fal keys and two Neon connection strings. `src/lib/services/CheckoutService.ts:231-236`, `src/lib/stripe.ts:23-29`, `docs/HANDOFF.md:79-82` | Live Stripe keys are stored in plain text beside the code, while the hand-off says Stripe and Resend are not set. `next dev` loads `.env`, and `assertStripeConfigured` accepts any value that is not the literal placeholder, so local checkout creates real, chargeable Stripe sessions and the success page calls the live API. The folder is shared with AI tools (this audit could read the files), and screenshots and chat pastes from this Mac have already exposed other secrets. | Anyone who obtains the file (a shared folder, a backup, a screenshot, a synced drive, malware in an npm install script) can create charges, issue refunds to their own cards, read all Stripe customer data and forge webhook events that mark orders paid. A developer or agent testing locally can take real payments by accident. | Roll the secret key and webhook secret in Stripe now. Keep only `sk_test_…` keys on the Mac. Put live keys only in Vercel's Production environment, marked Sensitive. Make `assertStripeConfigured` use `looksLikeRealStripeKey` (already in `src/lib/custom-orders/config-checks.ts:29`) and refuse a live key when `NODE_ENV` is not production. Correct `HANDOFF.md`. | Already urgent. |
| SEC-H2 | `src/app/api/personalization/analyze/route.ts:22`, `.../detect-language/route.ts:28`, `.../generate/route.ts:31`, `src/app/api/backgrounds/generate/route.ts:20`, `src/app/api/uploads/background/route.ts:18`; callers resolved in `src/lib/services/personalization/sessionAuth.ts:104-135` and `src/lib/services/BackgroundRouteService.ts:239-279`; redirects in `next.config.ts:28-60` | The Studio pages are "paused" only by page redirects. Their API routes are untouched, need no sign-in, and hand any visitor a signed guest cookie. `analyze` calls Gemini `gemini-2.5-flash` and falls back to OpenAI `gpt-4o` (`src/lib/ai/cultural-provider.ts:655, 679`); `detect-language` calls Gemini (`detectLanguageService.ts:110`); `backgrounds/generate` calls fal `flux/schnell`, downloads the result and stores it in the private Blob store plus two database rows (`BackgroundGenerationService.ts:124`, `BackgroundRouteService.ts:355-395`); `generate` renders calligraphy and sends an Inngest event (`generateService.ts:132`); `uploads/background` stores a visitor's image in the Blob store. The same routes exist on `origin/main`. | A script calls `/api/personalization/analyze` in a loop from a few addresses and spends the Gemini and OpenAI credit; the per-address limits are 25 to 30 a minute each and, per SEC-H3, are barely enforced on Vercel. The fal route also needs the key of an enabled background preset; whether any preset is enabled in the live database could not be checked. Storage and database fill with junk rows. | Until the Studio returns, start each of these handlers with `assertAdminApi()` (answer 404 otherwise) or delete them. Keep the GET of `/api/uploads/background` only if the admin gallery still needs it. Set provider-side spending caps regardless. | The day the site is linked publicly; the bill is the provider's limit, not the shop's. |
| SEC-H3 | `src/lib/security/rate-limit.ts:195-205` (store choice), `:213-216` (silent fallback), `:246` and `:270` (address fallback); `.env.example` leaves both `UPSTASH_*` empty; neither is required by `src/lib/env.ts:55-61` | Every public rate limit (uploads, custom request submission, private-link actions, checkout, catalog images, the legacy AI routes, the admin sign-in "brake") uses an in-memory map unless Upstash is configured. On Vercel each server instance has its own map and instances come and go, so the real limit is "N per instance", and it resets on every cold start. If Upstash errors, the code also falls back to memory without logging. Nothing warns that the limiter is not shared. (The admin lockout itself is database-backed and is not affected.) | Parallel requests land on different instances and each gets a fresh allowance. An attacker submits custom requests in bulk (each stores up to 30 MB of photos and, once Resend is set, sends an email to an address the attacker chooses), or drives SEC-H2. | Configure Upstash in Vercel for production and preview. Add both variables to the production start-up check in `src/lib/env.ts`, and log once when the memory store is used in production. Consider Vercel's firewall rate limiting on `/api/*` as a second layer. | Launch day, and the day `RESEND_API_KEY` is set (the request form becomes a way to send mail from the shop's domain to strangers). |
| SEC-H4 | `docs/HANDOFF.md:86-93`; git history commit `fabb491` (`scripts/test-printful.js`, `scripts/fetch-printful-mockups.ts`), reachable from `origin/main` and six other pushed branches | Three credentials are known to be exposed and are still listed as open: the Gemini key (shown in a screenshot), the admin authenticator setup key and recovery codes (pasted into a chat), and a Printful API key (hard-coded in two scripts in commit `fabb491`, which is on GitHub; its characters were not displayed during this audit). The files were removed in `39b9ac8` but the history keeps them. The value in history is not the same as `PRINTFUL_API_KEY` now in `.env` (compared by script, not displayed), which says nothing about whether the old one was revoked. | Whoever saw the chat has the second factor and ten recovery codes: admin then rests on the password alone. The Gemini key can be used by anyone who saw the screenshot. If the repository is or ever becomes public, the Printful key is found by automated scanners within minutes. | Rotate all three (items 1 to 3 of the hand-off list). Rotating is the fix; rewriting history is optional once the key is dead. Turn on GitHub secret scanning and push protection for the repository. | Already urgent; trivial to do. |

### Medium

| Id | Where | What is wrong | How it could be exploited | Fix | Becomes urgent |
|---|---|---|---|---|---|
| SEC-M1 | `origin/main` = `52391dc`; local `main` = `fd59ba4`; `.env.local` and `.env.neon` (same `DATABASE_URL`, same `ADMIN_SESSION_SECRET`; a Neon host, variables in the Vercel-Neon integration's format); `src/lib/env.ts:62, 99-104`; `src/lib/stripe.ts:13-20` | Environments are not clearly separated. (a) The docs say production runs "old marketplace code" from `main`, but `origin/main` was updated on 30 Nov and already contains admin sign-in, custom orders and the private link; the local `main` is four months stale. (b) The Mac's `.env.local` points at a Neon database with the same admin signing secret as `.env.neon`; if that is the production database, every local test, seed script and migration acts on live data. (c) A Vercel preview needs only `DATABASE_URL` and the five signing secrets; if previews are given the production values, every preview address serves the full admin and all customer data, with memory-only rate limits. | A mistake rather than an attack: a seed or migration run locally changes production; a test request sends a real email. For (c), a preview address leaked in a pull request gives an attacker a second, unmonitored copy of the sign-in page against the real database. | Decide and write down one database per environment (Neon branches make this free). Give previews their own database, their own secrets and Vercel Authentication. Fast-forward or delete the local `main`. Correct `HANDOFF.md`. | Before the first customer record exists. |
| SEC-M2 | `src/app/adm/admin/(panel)/custom-orders/actions.ts:268-290`, `page.tsx:50, 245`; `src/lib/custom-orders/retention.ts:10-11`; `src/lib/inngest.ts:630-720` (the only scheduled jobs: pending orders and draft sessions) | Customer photo retention (30 days after a request closes without an order, 365 days after delivery) is enforced only when the founder presses "delete expired files". Orphan uploads are swept only when the admin page is opened or another request is accepted. No scheduled job touches request files. Database rows with name, email and message are never deleted. There is no "delete everything for this customer" action; `deleteRequestFilesAction` removes one request's files only. | Not an attack: a privacy promise that depends on memory. Photos of children and deceased relatives stay in storage indefinitely if the button is not pressed, which widens any future breach and contradicts what the Terms will say. | Add a daily Inngest cron that calls `deleteExpiredFiles` and `sweepOrphanUploads`. Add an admin action that deletes a request's files and blanks its personal fields, and record the procedure. | Launch day. |
| SEC-M3 | `src/lib/auth/lockout.ts:10-11, 23`; `docs/AUTH_MOVE_PLAN.md:130, 257` (accepted) | More than 20 failed sign-in attempts from all addresses in 15 minutes locks sign-in for everyone, including the founder. Accepted in the review; still open. No alert is sent on lockout or on a successful sign-in. | Anyone who learns `/adm/admin/login` (it is in the repository and in every admin page's address) can keep the founder out with 21 requests every 15 minutes, for example while a customer is waiting on a quote. `--clear-lockout` needs the Mac and database access. | Keep the global brake but exempt a request that presents a valid recovery code or comes from a recently successful address; email the founder on lockout and on each sign-in. A Vercel firewall rule limiting the login path by address also helps. | When orders depend on the founder answering within a day. |
| SEC-M4 | `src/lib/services/CheckoutService.ts:231-236, 42`; `src/lib/env.ts:55-61`; `src/lib/services/stripe/StripeWebhookService.ts` (no `livemode` check); `docs/HANDOFF.md:95-98`; `docs/ADMIN_CLEANUP_REVIEW.md:70` | The payment code is sound on signature, idempotency and amounts (see "Checked and sound") but there is no switch between "keys present" and "selling". The moment a non-placeholder `STRIPE_SECRET_KEY` reaches a deployment, Buy Now checkout is open for every published design to ten countries, with no "requests only" mode. The webhook does not yet re-check a design made from an uploaded image, and does not compare the event's `livemode` with the key's mode. Deposits for custom orders are not built (`DEPOSIT_PAYMENT_BUILT` is false), so custom orders cannot be paid at all. | Adding keys "to test" on production starts taking real money for products that have never been made, shipped or priced for international postage. A test-mode event signed with a test webhook secret would be processed on a deployment holding that secret. | Add an explicit `CHECKOUT_ENABLED` setting, default off, checked in `assertStripeConfigured`. Reject events whose `livemode` does not match the key. Build the uploaded-design re-check before enabling. Narrow `ALLOWED_SHIPPING_COUNTRIES` to where the shop will really ship. | The day Stripe keys are added to Vercel. |
| SEC-M5 | `public/uploads/backgrounds/*Screenshot_2026-08-19*.png` (3 files), `public/uploads/gallery-mockups/david-mockup.png`; `public/fonts/` (17 commercial calligraphy fonts); `utm_temp.zip`, `wfonts_utm.zip` (tracked at the repository root) | Files that look like leftovers are tracked and, for `public/`, served to anyone at a guessable address. I could not view the screenshots. The font files are third-party work served for free download, and the zip archives of fonts sit in the repository. | Anyone can fetch `/uploads/backgrounds/<name>.png` and `/fonts/<name>.ttf`. If a screenshot shows a dashboard or a key, it is public. Font owners can object to redistribution. | Open the three screenshots; delete them if they are not shop pictures. Move fonts that are not licensed for web embedding out of `public/` (the app already serves licensed ones through `/api/fonts/[id]`). Remove the zip archives from git. | If the repository is public, or once the site has traffic. |
| SEC-M6 | `src/app/actions/cart.ts:591, 928, 1037, 1117`; `src/app/api/checkout/route.ts:86`; `src/app/api/checkout/gallery/route.ts:89`; `src/app/api/download/route.ts:55`; `src/lib/services/stripe/StripeWebhookService.ts:1449`; `src/app/actions/keepsake-admin.ts:277`; `src/app/actions/creator-studio.ts:211, 388, 468, 548` | These log the whole error object. Elsewhere the code logs only the error's name. Prisma, Stripe and Resend errors can carry the failing values (email, address, query fragments, request ids). Vercel keeps logs and anyone with project access reads them. | A logging integration or a shared Vercel login exposes customer details that were never meant to leave the database. | Log `error.name` (and a Stripe error's `code` and `requestId`) as the rest of the code does. | When real orders flow. |

### Low

| Id | Where | What is wrong | Fix |
|---|---|---|---|
| SEC-L1 | `src/app/api/admin/fonts/download/route.ts:12`, `fonts/toggle/route.ts:17`, `fonts/route.ts:43`, `gallery/create/route.ts:37`, `gallery/[id]/route.ts:39, 81`, `calligraphy/benchmark/route.ts:8`, `src/app/adm/admin/(panel)/studio/glyphs/route.ts:21` | These state-changing admin routes check the session first but have no same-origin check, unlike the newer admin routes. They are protected only by the cookie being `SameSite=Strict` and `__Host-`. That is sufficient in current browsers, but it is one layer where the rest of the admin has two. | Add the shared `sentFromThisSite` check (`src/lib/design-help/routes.ts:16`) to each. |
| SEC-L2 | `src/lib/security/tokens.ts:23` | Signing secrets are accepted at 16 characters at run time while start-up validation asks for 32. Only reachable if start-up validation is skipped. | Use 32 and `isPlaceholderSecret` in `requireSecret` and `getAnonSessionSecret`. |
| SEC-L3 | `.github/workflows/ci.yml` (job `playwright-e2e`, `env:`) | The CI signing secrets are readable strings that are long enough and do not match the placeholder patterns, so they would pass production validation if copied into Vercel. | Prefix them with `placeholder-` so `isPlaceholderSecret` refuses them. |
| SEC-L4 | `.env` (leftover names: `ADMIN_MASTER_PASSWORD`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `PRINTFUL_API_KEY`, `PRINTFUL_ACCESS_TOKEN`, empty duplicate `FAL_KEY`); `.env.local` (two pasted shell lines, `PRINTFUL_ACCESS_TOKEN`); `.claude/settings.local.json` untracked and not ignored; `tsconfig.audit.tmp.tsbuildinfo` | Dead credentials for services no longer used are still on disk and may still be valid at the provider. An untracked settings file can be committed by `git add .`. | Revoke the Supabase project keys and Printful tokens at the providers, delete the lines, add `.claude/` to `.gitignore`, commit the `.gitignore` change. |
| SEC-L5 | `src/lib/security/headers.ts:26-27` | The policy allows inline styles and images from any Vercel Blob store (`https://*.blob.vercel-storage.com`, any customer of Vercel) and from Printful's CDN, which is no longer used. Scripts are strictly limited (nonce and `strict-dynamic`), so this is defence in depth only. | Name the shop's own store host; drop the Printful host here and in `next.config.ts:144-149`. |
| SEC-L6 | `src/lib/email.ts:32`; `src/lib/security/tokens.ts:218-221`; `src/app/api/download/route.ts:18-27` | The legacy digital-download link carries a 20-day signed token in the query string, where it is written to access logs; the rate limit runs after the token is verified. Digital goods are not part of the current shop. | Remove the route with the rest of the legacy code, or shorten the life and move to a one-time code. |
| SEC-L7 | `src/lib/services/CheckoutService.ts:910-921` | A cart row with neither an owner nor a guest session can be checked out by anyone who knows its id (a random UUID). | Refuse carts with no owner. |
| SEC-L8 | `src/app/api/print-master/route.ts:19-26`; `src/app/api/uploads/background/route.ts:37` | The body is read into memory before the caller is identified (`print-master`) or without the capped reader used elsewhere (`uploads/background`). Vercel's 4.5 MB request cap bounds it. | Check the session first; use `readFormDataCapped`. |
| SEC-L9 | `src/lib/fonts/FontRegistryService.ts:860` | Admin-only font download fetches an allow-listed host without `redirect: "error"`, a time limit or a size cap. | Add all three, as the other server-side fetches have. |
| SEC-L10 | `src/app/adm/admin/(panel)/ai/calligraphy/page.tsx`, `fonts/page.tsx` | Two admin pages are client components guarded only by the layout's `requireAdmin` (`layout.tsx:17`). Their data routes do check the session, so nothing leaks; the rule "every page checks" has two exceptions. | Wrap each in a small server page that calls `requireAdmin()`. |
| SEC-L11 | `.github/workflows/ci.yml` | Actions are pinned by tag (`@v4`), not by commit. The workflow has `contents: read`, no secrets and uses `pull_request`, so the exposure is small. | Pin by commit hash when convenient. |
| SEC-L12 | `docs/AUTH_MOVE_PLAN.md`, `AUTH_MOVE_REVIEW.md`, this file, `src/lib/admin-path.ts:1` | The admin address and the full design of sign-in and lockout are written in the repository. Harmless while private; it removes the small benefit of an unlisted admin address if the repository becomes public. | Keep the repository private; do not rely on the address being secret. |

## Fixes from the security audit (15 Dec 2026)

Built the same day, after the audit above was written, then reviewed independently
(`SECURITY_FIXES_REVIEW_2026-12-15.md`) and corrected. The findings above are left as they
were found; this section says what changed. **Not yet run in a browser, against a database or
against Stripe.**

Two branches:

- `fix/close-legacy-endpoints`: two commits on top of GitHub's `main` (`3676fab`, `98d921e`).
  The closures only. No migration, no setting.
- `feat/design-help`: contains both of those (merged), plus the Online payments switch.

### SEC-H2: the old Studio's open services are closed (both branches)

One list decides it: `src/lib/security/legacy-api-paths.ts`.

| What | Now | Why |
|---|---|---|
| `/api/personalization/detect-language` | Closed: 404, does nothing | Nothing on the site calls it |
| `/api/personalization/generate` | Closed: 404, does nothing | Nothing calls it. It was the only visitor-reachable code that sent a job event |
| `/api/checkout/gallery` | Closed: 404, does nothing | Only the redirected gallery pages called it |
| `/api/checkout` with a Studio session (`{ sessionId, … }`, the digital download included) | Closed: 404, nothing looked up (review HF-M2) | The old Studio's own purchase. `/api/checkout` now accepts the cart form `{ cartId }` only |
| `/api/personalization/analyze` | Admin session first; 404 otherwise | The Admin Studio (sample builder) still uses it |
| `/api/backgrounds/generate` | Admin session first; 404 otherwise | Admin Studio |
| `/api/uploads/background` (POST and GET) | Admin session first; 404 otherwise | Admin Studio and the admin gallery form |
| Server actions `ensureStudioSessionAction`, `saveCompositionToSession` | Admin session first; refused otherwise | Admin Studio |
| Server action `addToCartAction` (the old Studio's add-to-cart; not the shop's) | Admin session first; refused otherwise (review HF-M1) | Admin Studio only |

- A closed service is refused twice: `src/proxy.ts` refuses the address before any handler
  starts (also with `/vi` in front, percent-encoded or in upper case), and the handler's first
  line refuses again, because a request sent with a prefetch header skips the proxy.
- A refusal looks nothing up, calls no outside service, hands out no guest cookie and logs
  nothing. (The direct-purchase refusal has to read the request body to see which form it is.)
- "Admin session first" also asks, for anything but a read, that the request came from a page
  of this site.
- No legacy code was deleted. To reopen something for visitors, change the list.
- `tests/legacy-api-closed.test.ts` puts **every route handler and every server action** of the
  site in exactly one class. A new route or action fails that test until it is classified, and
  a public route must name the request it accepts.
- The older Studio suites still test the paused code as a visitor; they open the gate through
  a test-only switch that nothing under `src/` may call and that throws on a live build.

### SEC-M4: an "Online payments" switch (`feat/design-help` only)

Admin, Finance, "Online payments: Off, Test or Live" (`/adm/admin/finance/payments`). Stored in
the database (migration 0018: three new tables, nothing altered). **Off is the default**, and
also the answer when the table is missing, the row is missing or the read fails.

**One switch per environment** (review PS-M1). The row is keyed by environment: `production`
(Vercel production), `preview` (a Vercel preview) or `development` (the Mac, or any server not
on Vercel; a local production build on the Mac is still `development`). Saving Test on the Mac
or on a preview cannot change what the live site does, even if they share one database. The
page says which environment it is editing and shows only that one.

| Switch (this environment) | Stripe key on the server | Where | Checkout |
|---|---|---|---|
| Off | any | anywhere | Closed |
| Test | test key | anywhere | Open (test cards, no money moves) |
| Test | live key | live site | Closed (mismatch) |
| Live | live key | live site (Vercel production) | Open |
| Live | test key | anywhere | Closed (mismatch) |
| any | live key | preview, local build, development machine | **Always closed**; the server log and the admin pages say "A live Stripe key is loaded on a development machine. Use test keys here." |
| Test or Live | no key, a template value, or a key that is neither | anywhere | Closed |

- Enforced on the server before the request body is read, in `/api/checkout`, and again in the
  functions that create an order and call Stripe. A closed checkout creates nothing and calls
  nothing.
- A visitor is told **one fixed sentence whatever the reason**, no key included (review PS-L1):
  "Online payment is not open yet…", in English or Vietnamese.
- While closed: a design page keeps showing its sizes and prices, to read, with "Request This
  Design" in place of Buy Now (PS-L6); **adding to the cart is refused on the server** with the
  same sentence, for an old tab or a direct call (PS-L5); the cart shows a sentence and "Send a
  request" in place of the checkout button; the checkout page says payment is not open yet.
- The kind of key (test or live) is read from the key's first letters on the server. The key
  itself is never shown, logged or sent to a page. A template value (containing "placeholder",
  "example", "replace_me", "changeme", the word "your", six or more x in a row, or shorter than
  20 characters) counts as no key (PS-L2). Bare "your" or "xxx" inside a long random key is not
  treated as a template, because a real key could contain them by chance.
- The admin can always choose Off. Test or Live is saved only when the key on that server is
  of that kind (and, for Live, the server is the live site), with a confirmation tick.
- Every change is appended to a history shown on the page (when, from → to, which admin, per
  environment) and written once to the server log, without any secret (PS-L3).
- "Live site" means Vercel's production deployment (`VERCEL_ENV=production`). If the shop ever
  moves off Vercel, change `isLiveSite` and `paymentsEnvironment` in
  `src/lib/payments/online-payments.ts`.
- In Test, anyone who visits that site can go through checkout with Stripe's test cards. Such
  orders are not real. Use Test on a preview or on the Mac, or only briefly on the live site.
- A Stripe payment page that was already open when the switch is turned Off can still be paid,
  and that payment is recorded. Off stops new checkouts.

**Stripe's messages (`/api/webhooks/stripe`): the switch is never asked** (review PS-M1). It
governs starting new payments, not recording what Stripe says has happened. After the
signature check, the kind of key on the server and the place decide:

| Server | Key loaded | Message | Switch | What happens |
|---|---|---|---|---|
| Live site | live | live | Off, Test or Live | **Processed** |
| Live site | live | test | any | Answered 200, not processed, listed for the admin (it belongs to a test environment) |
| Live site | test | live | any | **503**: not processed, Stripe sends it again until the live key is back; listed for the admin |
| Live site | test | test | any | Processed |
| Preview or development | test | test | any | Processed |
| Preview or development | test | live | any | Answered 200, not processed, listed (it belongs to the live site) |
| Preview or development | live | live | any | **503**: a live key is never used off the live site; Stripe sends it again; listed |
| Preview or development | live | test | any | Answered 200, not processed, listed |
| anywhere | none, a template value, or unrecognised | any | any | **503**: Stripe sends it again; listed |

So a live message that reaches the live site is either processed or asked for again. Nothing
answers a message that belongs to this server "received" and drops it.

- Tests: `tests/online-payments-switch.test.ts` runs the real payment route, the real webhook
  route (with real signatures) and the shop's add-to-cart in every state, and shows that a save
  in development does not change production's row. The older checkout suites say which
  position they run under through a stand-in (Test). GitHub's browser test job sets the switch
  to Test in its own throwaway database; that step has not been run yet.

### SEC-H3: rate limits not shared (warning only)

The limiter is unchanged. The Online payments page says whether Upstash is configured and
warns when it is not, and the server logs one line at start-up in production when it is not.
Still to do by the founder: create the Upstash database and set both variables in Vercel.

### Review findings and where each stands

| Id | What | Status |
|---|---|---|
| HF-M1 | Old Studio add-to-cart open to visitors | Fixed in `98d921e` (hotfix branch); every server action classified |
| HF-M2 | `/api/checkout` accepted the old direct purchase | Fixed in `98d921e`: cart form only |
| HF-M3 | Browser test job has no seeded catalog | **Not fixed.** The repo's seed script makes products DRAFT when `NODE_ENV=production`, which that job sets, so whether adding it makes the Buy Now smoke test pass could not be established. The job may already be red on `main` for this reason. That is not a reason to hold the hotfix: judge it on the `verify` job |
| HF-L1 | Hotfix must be merged with a merge commit | In the hand-off |
| HF-L2 | Public reasons did not name what is accepted | Fixed: each public route names its request |
| HF-L3 | Second origin check | On `feat/design-help` the legacy guard uses the shared `sentFromThisSite`. On the hotfix branch it keeps its own copy, because `main` has no shared one to import |
| PS-M1 | Live messages could be answered and dropped; one switch per database | Fixed: rule above; one row per environment |
| PS-M2 | Old direct purchase opened with Buy Now | Fixed through HF-M1 and HF-M2; tested with the switch on Test |
| PS-L1 | Different sentence with no key | Fixed |
| PS-L2 | Template keys read as test keys | Fixed, with the caution about "your" and "xxx" above |
| PS-L3 | No history of the switch | Fixed: history table, shown on the page; one log line |
| PS-L4 | Test-only setter had no guard | Fixed: throws on a live build; a test walks all of `src/` |
| PS-L5 | Add-to-cart not checked against the switch | Fixed: refused on the server while closed |
| PS-L6 | No price shown while Off | Fixed: sizes and prices stay, read-only; sentence changed. Founder to confirm the wording |
| PS-L7 | Migration 0017 was changed in place | Check query and steps in the hand-off |
| PS-L8 | Which database the commands change | Said in the hand-off |

### Still open after these changes

What a visitor without sign-in can still call that costs money, writes data or sends mail.

| What | What it does | Status |
|---|---|---|
| `/api/checkout` with `{ cartId }` | Creates an order and a Stripe session for the caller's own cart | On `feat/design-help`: behind the switch (Off by default). **On `main` after the hotfix alone it is still open whenever a real Stripe key is loaded**: the hotfix does not contain the switch. Until `feat/design-help` is deployed, keep a test key (or none) on production |
| The shop's cart actions (add, remove, change quantity, count) | Write cart rows for the caller's guest cookie | Accepted: the shop's own cart. On `feat/design-help` adding is refused while payments are closed. Limits are per server instance until Upstash is set (SEC-H3) |
| `submitCustomRequestAction`, `submitPersonalizedAction` | Store a request; send two emails once Resend is configured, one to an address the visitor types | Accepted in purpose. Set Upstash before `RESEND_API_KEY` (SEC-H3) |
| `/api/custom-requests/uploads` | Stores re-encoded photos privately; same-site, ticket, 4 MB a file, 16 a session | Accepted; same Upstash caveat |
| `/r/<token>` actions and files | Act on one request; need the private link | Accepted |
| Admin sign-in actions | Password and code checks; database lockout | Accepted (SEC-M3 stays open) |
| `/api/csp-report`, `/api/fonts/*`, `/catalog-image/*`, `/api/download` | Logging of a capped summary; read-only | Accepted |
| `/api/webhooks/stripe`, `/api/inngest` | Signature required | Accepted; the webhook rule is above |
| `creator-studio.ts` actions (two call Stripe Connect) | Need a signed-in customer; none can exist | Accepted while `getSessionUser()` returns null (a test pins this). Gate them before customer accounts return |
| The checkout page opened with `?sessionId=` | Shows the old Studio's summary for the caller's own session; its Pay button is refused | Left as it is: read-only |
| Old Studio services, direct purchase, old add-to-cart | | **Closed** (above) |

Not changed by either branch and still the founder's to do: SEC-H1 and SEC-H4 (rotate the
keys), SEC-H3 (Upstash), SEC-M1 (which database each environment uses), SEC-M2, M3, M5, M6 and
the Low items.

## What becomes urgent, and when

- **Today, before anything else:** SEC-H1, SEC-H4.
- **Before the site is linked or advertised:** SEC-H2, SEC-H3, SEC-M1, SEC-M5.
- **Before the first real customer request:** SEC-M2, SEC-M6, SEC-M3; counsel's wording on photo retention and on sending anything to an image service.
- **The day `RESEND_API_KEY` is set:** SEC-H3 (the request form sends mail to any address typed into it); confirm SPF, DKIM and DMARC for the sending domain.
- **The day Stripe keys reach Vercel:** SEC-M4 in full; confirm the webhook endpoint is registered for the production address only and that the webhook secret in Vercel belongs to that endpoint; SEC-L7.

## Checked and sound

- **No secret in git.** All branches' history was searched for Stripe, Resend, Google, OpenAI, GitHub, AWS, Slack and Blob token shapes, private keys, JWTs and connection strings with passwords. Only placeholders and CI dummies were found, plus the Printful key in `fabb491` (SEC-H4). `.env`, `.env.local`, `.env.neon` have never been committed; `.env.example` holds placeholders only.
- **No secret reaches the browser.** The only `NEXT_PUBLIC_` variable read is `NEXT_PUBLIC_APP_URL`. No `"use client"` file reads `process.env` other than `NODE_ENV`. Modules that hold keys import `server-only` (`src/lib/stripe.ts`, `email.ts`, `prisma.ts`, `ai/*`, `custom-orders/emails.ts`, `services/UploadService.ts`, `design-help/runtime.server.ts`). Source maps for the browser are not enabled in `next.config.ts`.
- **Admin password.** scrypt N=131072, r=8, p=1, 16-byte salt, constant-time compare, dummy work for unknown emails so timing does not reveal the admin's address (`src/lib/auth/password.ts:10, 108-123`). One failure message for every cause (`login/actions.ts`).
- **Authenticator and recovery codes.** 30-second step, one step of drift, each step usable once (`totp.ts:99-116`, `admin-sign-in.ts` `acceptTotpStep`); the secret is stored encrypted (AES-256-GCM, key derived from `ADMIN_SESSION_SECRET`, `secret-box.ts`); recovery codes are 50 bits, stored as keyed hashes, single use; five tries per challenge, challenge bound to the password step by a five-minute signed cookie.
- **Admin session.** The cookie only names a database row; expiry, revocation, the user's status and the ADMIN role are re-read on every request (`src/utils/admin/auth.ts:35-64`, `admin-identity.ts`). A new session id is issued at sign-in (no fixation). Cookie is `__Host-`, `HttpOnly`, `Secure`, `SameSite=Strict`, eight hours. Sign-out revokes the row; "sign out everywhere" revokes all.
- **Missing or weak `ADMIN_SESSION_SECRET`.** Admin pages and routes answer 404 and sign-in always fails when the secret is absent, shorter than 32 characters or a template value (`admin-identity.ts:16-25`); production start-up refuses to run (`src/lib/env.ts:113-125`, `src/instrumentation.ts`).
- **Every admin route checks the session first.** All 25 handlers in the 20 route files under `src/app/api/admin` and both under `src/app/adm` call `assertAdminApi()` before reading input; all 47 admin server actions call `requireAdmin()` on their first line. No exception found (see SEC-L1 and SEC-L10 for the two softer spots).
- **Server actions and CSRF.** Next 16 compares the `Origin` of a server action request with the host (`node_modules/next/dist/docs/01-app/02-guides/data-security.md:550`); `serverActions.allowedOrigins` is not set in `next.config.ts`, so no other origin is trusted. Action bodies are capped at 1 MB by default.
- **Private order link.** 32 random bytes (256 bits), only its SHA-256 is stored, compared in constant time, rotated when the admin reissues it, expires 30 days after the request closes (`src/lib/custom-orders/token.ts`). `/r/*` is sent `no-store`, `noindex`, `Referrer-Policy: no-referrer` (`next.config.ts:113-120`); the site loads no analytics or third-party script; CSP reports and logs replace the token with `/r/[token]` (`src/lib/security/csp-report-uri.ts`). Proof images are served only through the token (`src/app/r/[token]/files/[proofId]/route.ts`).
- **Uploads.** Size is capped while the body is read, type is decided by the first bytes, the image is decoded with a pixel limit and re-encoded (which drops camera and location data), SVG, PDF, GIF and HEIC are refused, the stored name is a server-made UUID, storage is private (`src/app/api/custom-requests/uploads/route.ts`, `src/lib/custom-orders/read-body.ts`, `upload-rules.ts`, `src/lib/services/UploadService.ts:120-165, 262-271`).
- **Server-side fetches.** Every server `fetch` goes to a fixed address (fal, IndexNow, Upstash) or to an allow-listed https host with private ranges refused and redirects off (`print-generator.tsx:305-400`, `BackgroundRouteService.ts:85-165`, `DigitalDownloadService.ts:51-104`, design-help `fetchAllowedImage`). No address typed by a visitor is fetched.
- **Injection.** No `$queryRawUnsafe` or `$executeRawUnsafe`; the two `$queryRaw` uses are tagged templates on admin pages. No command execution in `src/`. The one `dangerouslySetInnerHTML` is fixed JSON-LD text (`src/app/layout.tsx:68`). Email HTML escapes every value (`src/lib/custom-orders/emails.ts`, `src/lib/email.ts`); the founder's notice email carries only the request number.
- **Open redirects.** `next` after sign-in passes `safeRedirectPath` (`src/lib/security/redirect.ts:5-33`); Stripe return addresses are built from `NEXT_PUBLIC_APP_URL`.
- **Payment webhook.** The raw body is verified with `constructEvent` before anything is parsed (`src/app/api/webhooks/stripe/route.ts:11-41`); each event id is processed once under a database lease; the paid amount and currency are compared with the order's stored totals (`StripeWebhookService.ts:405-485`); prices are computed on the server from the catalog, the client sends only ids and a quantity (`CheckoutService.ts:46-90`); Stripe session creation uses an idempotency key per order (`:830`).
- **Checkout success page.** An order is shown only to the guest cookie that placed it or to the holder of the Stripe session id; an order number alone shows nothing (`src/app/checkout/success/page.tsx:94-101`).
- **Guest cookies.** `tb_anon_session` is a signed token, `HttpOnly`, `Secure` in production, `SameSite=Lax`, 30 days; orders, carts and assets are matched on the verified id.
- **Old creator actions are dead.** `src/app/actions/creator-studio.ts` requires a signed-in user and `getSessionUser()` always returns null (`src/lib/auth/session.ts:19-21`).
- **Headers.** CSP with a per-request nonce and `strict-dynamic`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'self'`; HSTS two years with preload; `nosniff`; `X-Frame-Options: SAMEORIGIN`; no CORS headers anywhere; admin pages carry `X-Robots-Tag: noindex` and are left out of `robots.txt` on purpose. Error pages log and show only a digest.
- **CI.** `permissions: contents: read`, `pull_request` (not `pull_request_target`), no repository secrets used.
- **Dependencies in the lock file.** All 885 packages resolve from the npm registry; none from git or a URL.

## Cannot verify from the code

| Question | Where to look |
|---|---|
| Is the GitHub repository private? Are secret scanning and push protection on? Is `main` protected (pull request required, no force push)? | GitHub, repository Settings: General (visibility), Code security, Branches. |
| Which commit is production serving, and does it start? (Production start-up requires Stripe, Inngest and Blob settings.) | Vercel, project, Deployments: the Production row and its build log. |
| Which environment variables exist in Vercel for Production and for Preview, and do they share the database, the Blob store or the signing secrets? | Vercel, project Settings, Environment Variables. Compare the Neon host of each `DATABASE_URL`. |
| Are preview deployments protected? | Vercel, project Settings, Deployment Protection (Vercel Authentication should be on for previews). |
| Is the Mac's `.env.local` database the production database? | Neon console: compare the endpoint id in the connection string with the production branch. |
| Were the Gemini, Printful, OpenAI, fal, Resend keys and the Neon password rotated? Are the leftover Supabase keys and project still alive? | Each provider's dashboard. For Stripe: Developers, API keys (roll), and Webhooks (which endpoints exist and where they point). |
| Did anything use the live Stripe key? | Stripe dashboard in live mode: Payments, and Developers, Logs. |
| Is `GOOGLE_GENAI_DEBUG` or `INNGEST_DEV` set anywhere? (The first prints the Google key; the second removes Inngest request signing.) | Vercel Environment Variables, both environments. Neither should exist. |
| Is the Blob store private, and what is in it? | Vercel, Storage, the Blob store's settings and file list. |
| What do the three screenshots in `public/uploads/backgrounds/` show? | Open them on the Mac. |
| Are the admin lockout rows and the single admin account as expected (one ADMIN user, no stray users with the role)? | Database: the `User`, role link and admin session tables, or Prisma Studio. |
| Neon backups and how long they keep deleted customer data. | Neon console, project settings (history retention). State it in the privacy text. |
| Known vulnerabilities in the installed versions. | Run `npm audit` and `npm outdated` on the Mac with network. Check advisories for: `next` 16.3.0, `react` and `react-dom` 19.2.8 (server components advisories), `prisma` 6.19.3, `sharp` 0.34.5 and 0.35.5 (libvips), `fabric` 7.4.0 with `jsdom` 26.1.0 and `canvas` 3.2.3, `@resvg/resvg-js` 2.6.2, `satori` 0.29.0, `undici` 6.28.0, `protobufjs` 7.6.5, `inngest` 4.18.1, `jose` (two versions installed: 5.10.0 and 6.2.9). Packages with install scripts: `@google/genai`, `@prisma/client`, `@prisma/engines`, `prisma`, `canvas`, `protobufjs`, `sharp`, `unrs-resolver`. `@types/fabric` and `framer-motion` plus `motion` look unused or duplicated and can probably go. Node engine is `>=22.15`; CI uses Node 24; confirm Vercel's Node version matches. |

## Personal data: what is kept and who receives it

| Data | Where | Kept | Sent outside |
|---|---|---|---|
| Customer photos and reference pictures | Private Vercel Blob store, re-encoded; rows in the request file table | Until the founder presses the delete button after the retention date (SEC-M2) | Not sent to fal, Google or OpenAI by the current code: the design-help routes accept ids of generated images only and text the server writes (`src/app/api/admin/design-help/*`). Whether colour names sampled from a photo may be sent is an open founder decision. |
| Name, email, message, occasion, sizes | Neon Postgres | Never deleted by code | Email address and name go to Resend when it is configured. |
| Shipping address, payer email | Stripe (collected on Stripe's page); order rows in Postgres | Never deleted by code | Stripe. |
| Guest text typed into the old Studio | Postgres; sent to Google and OpenAI by the live legacy routes (SEC-H2) | Draft sessions cleaned daily by an Inngest job | Google, OpenAI. |
| Visitor address | Only as a keyed hash (admin sign-in records, upload tickets); raw in Upstash keys when configured, and in Vercel's logs | 30 days for sign-in records | Upstash, Vercel. |
| Admin email, password hash, sealed authenticator secret, recovery code hashes | Postgres | Until replaced | None. |

## Every live route and server action, and who may call it

"Anyone" means no sign-in; "guest cookie" means the signed `tb_anon_session` cookie, which the site hands to any visitor.

### Route handlers

| Route | Methods | Who may call | Notes |
|---|---|---|---|
| `/adm/admin/keepsake-editor/fonts/[id]` | GET | Admin | Font bytes |
| `/adm/admin/studio/glyphs` | POST | Admin | Glyph check; no origin check (SEC-L1) |
| `/api/admin/calligraphy/benchmark` | POST | Admin | No origin check |
| `/api/admin/catalog-images/[id]/original` | GET, POST | Admin; POST same-origin | Print original, in parts |
| `/api/admin/catalog-images/[id]/original/complete` | POST | Admin, same-origin | |
| `/api/admin/catalog/designs/upload` | POST | Admin, same-origin | New design from an image |
| `/api/admin/custom-orders/[id]/concepts/[conceptId]` | GET, DELETE | Admin; DELETE same-origin | |
| `/api/admin/custom-orders/[id]/files/[fileId]` | GET | Admin | Customer photo |
| `/api/admin/custom-orders/[id]/proofs` | POST | Admin, same-origin | |
| `/api/admin/custom-orders/[id]/shown-link` | POST | Admin, same-origin | |
| `/api/admin/design-help/backgrounds` | POST | Admin, same-origin | Calls fal or Google; daily limit in code |
| `/api/admin/design-help/images/[imageId]` | GET, DELETE | Admin; DELETE same-origin | |
| `/api/admin/design-help/upscale` | POST | Admin, same-origin | Calls fal |
| `/api/admin/design-templates/[designId]/files/[assetId]` | GET | Admin | |
| `/api/admin/design-templates/[designId]/layers` | POST | Admin, same-origin | |
| `/api/admin/design-templates/[designId]/project` | GET | Admin | |
| `/api/admin/fonts` | GET, DELETE | Admin | No origin check |
| `/api/admin/fonts/download` | POST | Admin | No origin check; server fetch (SEC-L9) |
| `/api/admin/fonts/toggle` | POST | Admin | No origin check |
| `/api/admin/gallery/[id]` | PATCH, DELETE | Admin | No origin check |
| `/api/admin/gallery/create` | POST | Admin | No origin check |
| `/api/admin/studio/samples` | POST | Admin, same-origin | |
| `/api/print-master` | POST | Admin, or a request signed with `FULFILLMENT_SECRET_KEY` | Body read before the check (SEC-L8) |
| `/api/backgrounds/generate` | POST | **Anyone** (guest cookie issued on the spot) | Legacy. Spends fal credit, writes Blob and database (SEC-H2) |
| `/api/personalization/analyze` | POST | **Anyone** (guest cookie issued on the spot) | Legacy. Calls Gemini, then OpenAI |
| `/api/personalization/detect-language` | POST | **Anyone** (guest cookie issued on the spot) | Legacy. Calls Gemini |
| `/api/personalization/generate` | POST | Anyone holding a guest cookie | Legacy. Renders, sends an Inngest event, writes database |
| `/api/uploads/background` | POST | **Anyone** | Legacy. Stores an image privately |
| `/api/uploads/background` | GET | The asset's guest owner, or admin, or anyone if the asset is marked public | |
| `/api/checkout` | POST | Anyone; cart must belong to the caller's guest cookie | Answers 503 until a Stripe key is set |
| `/api/checkout/gallery` | POST | Anyone | Legacy gallery purchase; same 503 |
| `/api/download` | GET | Holder of a signed download token | Legacy digital download (SEC-L6) |
| `/api/webhooks/stripe` | POST | Stripe (signature) | |
| `/api/inngest` | GET, POST, PUT | Inngest (signing key, required in production) | |
| `/api/csp-report` | POST | Anyone (browsers) | 16 KB cap, logs a redacted summary |
| `/api/custom-requests/uploads` | POST | Anyone, same-origin, with a server-issued upload ticket | 4 MB per file, 16 files per session |
| `/api/fonts/[id]` | GET | Anyone | Fonts enabled for web embedding only |
| `/api/fonts/active` | GET | Anyone | Font list |
| `/catalog-image/[file]` | GET | Anyone | Published catalog pictures; fixed widths only |
| `/r/[token]/files/[proofId]` | GET | Holder of the private link | Proof pictures |

### Server actions

A server action can be called by anyone who sends the right request to any page, whether or not the page that uses it is redirected. "Admin" means `requireAdmin()` is the first statement.

| File | Actions | Who may call |
|---|---|---|
| `src/app/adm/admin/(sign-in)/login/actions.ts` | `signInWithPasswordAction`, `verifySignInCodeAction`, `signOutAction`, `signOutEverywhereAction` | Anyone (this is the sign-in itself); database lockout applies |
| `src/app/adm/admin/(panel)/custom-orders/actions.ts` | 19 actions: quotes, sending designs, new link, brief, notes, status, file deletion, expiry, design-help settings | Admin |
| `src/app/adm/admin/(panel)/catalog/templates/actions.ts` | 4 actions | Admin |
| `src/app/adm/admin/(panel)/background-presets/actions.ts` | 4 actions | Admin |
| `src/app/actions/category-admin.ts` | 9 actions | Admin |
| `src/app/actions/keepsake-admin.ts` | 4 actions (product, variant, design, order fulfilment) | Admin |
| `src/app/actions/uploaded-design.ts` | 3 actions | Admin |
| `src/app/actions/fonts.ts`, `gallery.ts`, `indexnow.ts` | `toggleFontStatus`, `createGalleryItem`, `getGalleryItemById`, `pingIndexNow` | Admin |
| `src/app/custom/request/actions.ts` | `submitCustomRequestAction` | Anyone; rate limited (SEC-H3); stores a request and, when Resend is set, sends two emails |
| `src/app/design/[slug]/personalize/actions.ts` | `submitPersonalizedAction` | Anyone; same |
| `src/app/r/[token]/actions.ts` | `acceptQuoteAction`, `approveDesignAction`, `requestChangeAction` | Holder of the private link |
| `src/app/r/[token]/swap-actions.ts` | `swapPhotoAction` | Holder of the private link, when the admin has allowed a swap |
| `src/app/actions/cart.ts` | add, remove, change quantity, count (7 actions) | Anyone; acts only on the caller's guest cart |
| `src/app/actions/composition.ts` | `ensureStudioSessionAction`, `saveCompositionToSession` | Anyone (legacy Studio); writes session rows for the caller's guest cookie |
| `src/app/actions/creator-studio.ts` | 4 creator actions | Nobody: they need a signed-in user and there is no customer sign-in |
