---
name: thibut-auth-and-route-classification
description: Rules for any new or changed route.ts, server action ("use server"), sign-in, session or cookie in Thi Bút. Use before adding an endpoint or action, or touching admin, artist studio or guest identity.
---

# Identity, routes and actions

## Three separate identities

| Who | Guard | Where |
|---|---|---|
| The founder (admin) | `requireAdmin()` on pages and actions, `assertAdminApi()` in routes | `src/utils/admin/auth.ts` |
| An invited artist (`/studio`) | `requireArtist()` | `src/lib/artists/studioSession.ts` |
| A guest customer | signed `tb_anon_session` cookie | `src/lib/security/tokens.ts` |

- An artist's `User` row has no email, no role and status `CLOSED`; studio access lives in
  `ArtistStudioAccess` / `ArtistSession`. Never give an artist a role, an email on `User`, or any
  path through `requireAdmin`.
- The studio's secret `ARTIST_SESSION_SECRET` must differ from every other secret; without it
  the studio is closed (`src/lib/artists/studioRuntime.ts`).
- There are no customer accounts. `getSessionUser()` returns null; actions that need a signed-in
  customer are therefore unreachable, and a test pins that.

## Every handler and action

1. **The guard is the first line**, before reading the body or touching the database.
2. **Writes check the request came from this site**: `sentFromThisSite(headers)`
   (`src/lib/design-help/routes.ts`; the studio has its own in `src/lib/artists/studio.ts`).
3. **Validate input with zod**, read bodies with a size cap, refuse unknown fields (`.strict()`).
4. **Refuse with one fixed sentence** that does not say why (unknown, wrong, expired and used all
   look the same), and take the same time and database work for a known and an unknown address
   (see `src/lib/artists/studioAuth.ts`).
5. **Limits are counted in the database after recording the request**, so parallel requests are
   included in their own count. Rate limits use `enforceDistributedRateLimit`
   (`src/lib/security/rate-limit.ts`); they are only shared across servers when Upstash is set.
6. **Classify it**: add every new `route.ts` address and every exported server action to
   `tests/legacy-api-closed.test.ts` as `ADMIN`, `ARTIST`, `WEBHOOK` (with its signature proof) or
   `PUBLIC` (with the reason and the request it accepts). The test fails until you do.
7. Closed legacy Studio services stay closed: `src/lib/security/legacy-api-paths.ts` and
   `src/proxy.ts`. Reopening one is a founder decision.

## Cookies and tokens

`__Host-` prefix, `HttpOnly`, `Secure`, `SameSite=Strict` (admin) or `Lax` (guest) on the live
site. Store only a keyed hash of a code or token, compare in constant time, never log either.
