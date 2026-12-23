# Wave 0b Hygiene review — 2026-12-23

**Reviewer:** Independent read-only auditor (`thibut-auditor` protocol), fresh context.
**Branch:** `fix/wave-0b-hygiene` (branched from `chore/claude-harness` @ `e3deee1`).

**Initial Verdict:** Wave 0b is largely clean, disciplined, and well-tested — SEC-L1, SEC-L10, the `LanguageSwitch` Next.js 16 `<Suspense>`/`useSearchParams()` migration, the How It Works bilingual copy + `onlinePaymentsOpen()` gate, the CI catalog seed fix (`HF-M3`), and all 6 updated pinning test suites are sound. **Hold merge until one Medium finding (`W0B-M1`) is fixed.**

**Resolution Status (2026-12-23):** `W0B-M1` (Medium) and `W0B-L1` (Low) are **FIXED with regression tests** in `tests/wave-0b-hygiene.test.ts`. Zero High or Medium findings remain open.

---

## Findings

### High

None found.

### Medium

| Id | Severity | Status | Where (file:line) | What was wrong | Fix & Regression Test |
|---|---|---|---|---|---|
| W0B-M1 | **M** | **FIXED** | `src/lib/services/stripe/StripeWebhookService.ts:834-837`, `:858-861`, `:1465-1468`; `tests/wave-0b-hygiene.test.ts:86-100` | Three `console.error(...)` calls in `StripeWebhookService.ts` still passed whole caught error objects (`inngestErr`, `emailErr`, `updateErr`) instead of `errorSummary(...)`. The SEC-M6 pinning test missed them because `BARE` only matched exact names, skipped arg 0, did not check `${...}` interpolations, and exempted `instanceof` checks on `.message`. | Wrapped `inngestErr`, `emailErr`, and `updateErr` in `errorSummary(...)`. Replaced the SEC-M6 pinning test with a balanced-paren argument extractor checking all arguments for bare `*Err`/`*Error` identifiers, `.message`/`.stack` accesses, and `${err}` template interpolations (`SEC-M6 / W0B-M1` in `tests/wave-0b-hygiene.test.ts`). |

### Low

| Id | Severity | Status | Where (file:line) | What was wrong | Fix & Regression Test |
|---|---|---|---|---|---|
| W0B-L1 | **L** | **FIXED** | `src/app/shop/checkout/checkoutLoader.ts:299`, `:546`; `src/lib/services/CheckoutService.ts:1270` | `loadCheckoutViewData` still wrapped cart and personalization-session ownership checks in `if (cart.userId \|\| cart.anonymousSessionId)` / `if (resolvedSession.userId \|\| resolvedSession.anonymousSessionId)`, and legacy direct checkout in `CheckoutService.ts:1270` had the same conditional wrapper, letting an ownerless row be viewed if its UUID were known. | Removed all three conditional wrappers so ownerless carts and personalization sessions are unconditionally refused (`status: "empty"` on view, `403` on checkout). Added `SEC-L7 / W0B-L1` regression assertions in `tests/wave-0b-hygiene.test.ts`. |
| W0B-L2 | **L** | **DEFERRED** (acceptable at launch volume) | `src/lib/retention/retentionSweep.ts:51-91`, `src/lib/retention/retentionCron.ts:47-60`, `src/app/api/inngest/route.ts:11` | All 6 retention parts run sequentially inside one `step.run("retention-pass-N", ...)` under a 60-second `maxDuration`. Under a large backlog of expired Blob files, a single pass could approach the timeout before checkpointing. Three parts swallow their own errors internally, so `partsFailed` only counts throws from the other parts. | Acceptable at current launch volume. Before high order volume, split each of the 6 parts into its own `step.run(...)` per round or lower cron batch caps. |

### Notes

| Id | Severity | Where (file:line) | Finding |
|---|---|---|---|
| W0B-N1 | **N** | `.github/workflows/ci.yml:107, 111-121`; `src/lib/env.ts:89-123` | **SEC-L3 deferral verified factually accurate:** `playwright-e2e` runs with `NODE_ENV: production`, triggering `validateServerEnv(enforceProdRules = true)` which rejects `placeholder-` secrets. Future improvement: generate ephemeral CI secrets per run via `openssl rand -hex 32 >> $GITHUB_ENV`. |
| W0B-N2 | **N** | `src/lib/custom-orders/workflow.ts:1377` | Automated `dailyRetentionSweep` deletions record `FILES_DELETED` with `actor: "ADMIN"`, identical to manual button presses. Optional future cleanup: allow passing `"SYSTEM"` if distinguishing automated vs manual deletion becomes useful. |

---

## Checked and sound

1. **`LanguageSwitch` (`src/components/layout/LanguageSwitch.tsx`, `src/i18n/locale.ts`):** Verified against Next.js 16 `useSearchParams` docs. `<Suspense fallback={<SwitchLink className={className} search="" />}>` avoids CSR bailout errors; `RootLayout` already calls `await connection()` and `await headers()`, so SSR and hydration match. `safeQuery()` strips secret-looking keys (`token`, `session`, `secret`, `password`, `signature`, `apikey`, `key`, `code`, `sig`, `auth`), preserves multi-value params, and bounds length at 512 chars.
2. **SEC-L1 (`sentFromThisSite` on 7 older admin write routes):** All 7 routes (`fonts/download` POST, `fonts/toggle` POST, `fonts/route.ts` DELETE, `gallery/create` POST, `gallery/[id]` DELETE & PATCH, `calligraphy/benchmark` POST, `adm/admin/(panel)/studio/glyphs` POST) check `assertAdminApi()`, then `sentFromThisSite(req.headers)` returning 404 before body/param reads. Audited all 17 admin write route files (21 write handlers total) — 100% now enforce same-origin checks. Verified browser `fetch()` callers send `Origin` on `POST`/`PATCH`/`DELETE`.
3. **SEC-M2 (Automated daily retention cron):** Audited all 6 retention parts and transitive dependencies — none call `cookies()`, `headers()`, `requireAdmin()`, or `after()` during retention execution. `dailyRetentionSweep` uses Inngest v4 `triggers: [{ cron: "30 8 * * *" }]`, is registered in `/api/inngest/route.ts`, stops when done/stuck/at `RETENTION_MAX_ROUNDS`, and logs counts and part names only.
4. **SEC-M6 (`errorSummary()` in `src/lib/security/log-safe.ts`):** Pure, zero-import helper enforcing `TOKEN = /^[A-Za-z0-9_.-]{1,80}$/` on `name`/`type`/`code`/`requestId`, preventing leakage of emails, addresses, SQL, or signed URLs.
5. **SEC-L7 (Ownerless cart refusal):** `CheckoutService.ts` unconditionally requires `ownsByUser || ownsByAnon`; both cart add actions mint a fresh signed `anonId` before calling `resolveOrCreateActiveCart`, so the new guard cannot break legitimate guest flows.
6. **SEC-L10 (Server-page `requireAdmin()` wrappers):** Both `fonts/page.tsx` and `ai/calligraphy/page.tsx` are async Server Components calling `await requireAdmin()` before rendering their client components. All 38 `page.tsx` files under `src/app/adm/admin/(panel)/` now check `requireAdmin()` on the server.
7. **How It Works bilingual copy (`src/app/how-it-works/page.tsx`, `src/i18n/en.ts`, `src/i18n/vi.ts`):** `onlinePaymentsOpen()` fails closed (`false`); EN and VI copy are natural, consistent with `/custom` and `paymentsClosedNote`, use strict `"bạn"` voice, and pass `tests/vietnamese-voice.test.ts`.
8. **CI (`ci.yml`) and Pinning Tests:** `NODE_ENV=development npm run db:seed:keepsakes` scopes cleanly to the seed step in `playwright-e2e`; all 7 edited test files preserve 100% of original guarantees.

---

## Verification Notes (Closed After Fixes)

- `npm run typecheck`, `npx eslint --max-warnings=0 src tests e2e`, `npm test`, and `npm run build` are re-run after applying `W0B-M1` and `W0B-L1` fixes.
- Live Inngest Cloud sync for `daily-retention-sweep` and CI `playwright-e2e` against seeded Postgres are verified on push/deploy (see `docs/HANDOFF.md`).
