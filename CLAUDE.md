@AGENTS.md

# Thi Bút — rules for every agent

Thi Bút sells hand-made work by Vietnamese artists, reproduced to order (wall art, counter
displays, keepsakes), in English and Vietnamese. This file is the single source of agent rules
for this repository. `.agents/rules/` only points here.

## Read before changing anything

| Topic | Where |
|---|---|
| Plan of record (phase 2: shop, artists, studio, partners) | `docs/PHASE2_PLAN.md` |
| Where the project stands, deploy steps | `docs/HANDOFF.md` |
| Security findings and what is still open | `docs/SECURITY_AUDIT_2026-12-15.md` |
| Invariants INV-001..014, bounded contexts | `SYSTEM_ARCHITECTURE.md` (Part 0 first: the calligraphy Studio is paused) |
| Colours, type, spacing, components | `DESIGN.md` |
| Next.js 16 APIs (they differ from older versions) | `node_modules/next/dist/docs/` |

Before building a feature, look for what already exists (`src/lib/<area>/`, `docs/*_PLAN.md`,
`docs/*_REVIEW.md`). Extend existing tables and modules; never add a parallel concept.

## Non-negotiable rules

1. **Money is `BigInt` minor units** (`1999n` = $19.99). No floats, no `Number(...Minor)`, no
   `.toFixed(2)`. Format with `formatMinor` (`src/lib/money.ts`). The server prices everything
   (`src/lib/pricing/quote.ts`); a client-sent price is never trusted.
2. **Migrations are additive.** New tables beside existing ones; readers tolerate a missing table.
   Never edit a migration that has been applied. Skill: `thibut-additive-migrations`.
3. **Three separate sign-ins.** Admin (`requireAdmin` / `assertAdminApi`, `src/utils/admin/auth.ts`),
   artist studio (`requireArtist`, `src/lib/artists/studioSession.ts`), and guest customers
   (signed `tb_anon_session` cookie). An artist can never pass an admin check.
4. **Every new `route.ts` and every new server action** is classified in
   `tests/legacy-api-closed.test.ts`, or the tests fail. Skill: `thibut-auth-and-route-classification`.
5. **An artist's artwork, proof pictures and application samples are never sent to an AI
   service.** Only text, by an admin button press, as a draft. `tests/artist-work-no-ai.test.ts`
   pins this. Skill: `thibut-artist-rights-no-ai`.
6. **Online payments follow the per-environment switch** (`PaymentSettings`: OFF / TEST / LIVE,
   `src/lib/payments/gate.ts`). Off is the default. A live Stripe key never works off Vercel
   production. Skill: `thibut-money-ledger-payments`.
7. **Every ledger transaction sums to zero** (INV-009). Orders keep frozen snapshots; nothing is
   recalculated from live prices (INV-003..006).
8. **UI uses Stitch tokens only** (`DESIGN.md`): no `[#hex]` classes, no `style={{` (at most two,
   justified), touch targets `min-h-11`, `ConceptRenderBadge` on every concept render.
   Products are "crystal-look resin", never "glass" or "crystal".
9. **Both languages.** English and Vietnamese text in `src/i18n/en.ts` and `vi.ts`. Vietnamese
   addresses the customer as "bạn" (`tests/vietnamese-voice.test.ts`). Shop addresses come from
   `src/lib/shop-paths.ts`, never typed by hand. Skill: `thibut-bilingual-editorial-ui`.
10. **Private files stay private.** Uploads: capped body, first bytes checked, re-encoded with
    `sharp`, stored under a server-made name in private storage. Original artwork is never
    overwritten (INV-001).
11. **Logs carry no customer data, codes, tokens or secrets.** Log `error.name`, not the error.

## The database and secrets

- `.env.local` points at the **production** Neon database. `npm run dev`, `npm test` and
  read-only scripts are allowed. Anything that writes data needs the founder's approval each
  time: `prisma migrate deploy|reset`, `prisma db push|execute`, seed or fill scripts with
  `--apply`, `node --env-file=.env.local …`. Test records you create through the app start
  with `TEST —` and are deleted afterwards.
- Never print, copy or summarise the values in `.env`, `.env.local` or `.env.neon`. Names only.
- Never `git push` without being asked. Pull requests merge with **"Create a merge commit"**.

## Commands

```bash
npm run typecheck                         # tsc --noEmit
npx eslint --max-warnings=0 src tests e2e
npm test                                  # ~880 unit and contract tests, ~90 s
node --import ./scripts/test-loader.mjs --test tests/<file>.test.ts   # one file
npm run build
npm run test:db                           # needs TEST_POSTGRES_URL (CI Postgres)
npm run test:e2e                          # Playwright, against a built app
```

**Known failures in a sandbox only** (pass on a normal Mac and in CI; do not "fix" them):
- `tests/design-help-upscale.test.ts` "a real redirect is not followed" (needs a loopback server)
- `tests/keepsake-fulfillment.test.ts` (macOS keychain `SecItemCopyMatching failed -50`)

The test count must never go down.

## How work is done here

One stage at a time, each in three steps (this is how every stage since November was built):

1. **Build** (`thibut-developer`): a short-lived branch from `main`, pure domain modules with
   injectable store ports, the store, the route or action, the UI in both languages, and tests.
2. **Independent review** (`thibut-auditor`, fresh context, read-only): it returns findings
   numbered H/M/L/N; the main session saves them as `docs/<STAGE>_REVIEW.md`.
3. **Fix and verify** (`thibut-developer`, then `thibut-tester`): every High and Medium fixed with
   a regression test; all commands above green. `thibut-release-guard` checks the migration
   order, the hand-off note and the rollback before the pull request.

The main session is the orchestrator: it splits work, briefs each agent with files, acceptance
gate and tests to add, saves review files, and owns the pull request. Subagents do not launch
other subagents.

## Founder decisions on record (Dec 22, 2026)

- Canonical addresses stay `/shop/...`, `/artists/...`, `/verses` (no `/artworks` tree).
- Products are subcontracted to local makers at the start. Shipping route per job:
  via Thi Bút (pick up, inspect, ship; default) or maker ships direct (out of state or volume).
  A new maker's first order always goes via Thi Bút.
- Artists outside the US sign a W-8BEN in the studio; 30% IRS withholding on their share.
  No valid tax form, no payout.
- Still open: the commission split (proposed 20% standard / 15% founding), holding period,
  payout minimum, and whether withholding applies to every sale or only US-shipped ones.
  No royalty or payout code until these are settled.
