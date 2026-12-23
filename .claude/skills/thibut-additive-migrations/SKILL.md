---
name: thibut-additive-migrations
description: Rules for any change to prisma/schema.prisma or prisma/migrations in Thi Bút. Use before adding a table, column, index or migration, or when reading a table that may not exist yet on every database.
---

# Additive migrations

The shop, previews and the Mac can run code that is ahead of, or behind, the database. Every
schema change since November (`0011`–`0025`) was written so either order is safe. Keep it so.

## Rules

1. **Add, never alter.** New data goes in a **new table beside the existing one** (one row per
   parent, keyed by the parent's id), not in a new column on a table that is read in many places.
   Examples: `DesignMaterial`, `DesignProvenance`, `ArtistDetail`, `CatalogTextVi`,
   `DesignRequestLocale`. A new column is acceptable only on a table you just created.
2. **No destructive SQL**: no `DROP`, no `ALTER ... DROP COLUMN`, no type change or `NOT NULL` on
   a column in use, no rename. Retire something by leaving it unread (see the LEGACY comments on
   `ProviderVariant` and `FulfillmentProviderRecord` in `prisma/schema.prisma`).
3. **Never edit a migration that has been applied anywhere.** Check with the founder; the live
   database is the one `.env.local` points at. (0025 was changed in place only because it had not
   been applied, and `docs/HANDOFF.md` says so.)
4. **Readers tolerate the table being missing.** Catch Prisma `P2021` (table) and `P2022`
   (column), and the `TypeError` of a client generated before the model existed; then behave as
   "not set" and hold off re-reading for a minute. Model: `isMaterialFinishSchemaMissing` in
   `src/lib/catalog/materialFinish.ts`. A missing table is never shown to a customer as "nothing
   here" when it means "could not read" (review L9 of stage A1).
5. **Write the database rules in SQL** that Prisma cannot express: `CHECK` constraints for enum-like
   text columns, partial unique indexes (e.g. one `PENDING` `ArtistProfileChange` per artist).
   Mention them in a `///` comment on the model.
6. **Schema and SQL must match.** Add a test like the existing "migration 00NN adds N tables and
   alters nothing; names match the schema" (see `tests/artists.test.ts`,
   `tests/artist-studio.test.ts`).
7. **Money columns are `BigInt`** with a `currency` beside them. Financial and legal rows are never
   cascaded away or hard-deleted.
8. **Numbering**: on a branch, name the folder by feature; the release guard gives it the next
   number (`00NN_<name>`) when the pull request is ready, so parallel branches do not collide.

## Applying (founder only, each time approved)

```bash
node --env-file=.env.local node_modules/prisma/build/index.js migrate status   # read first
node --env-file=.env.local node_modules/prisma/build/index.js migrate deploy
npx prisma generate
```

Never plain `npx prisma migrate …` (it reads `.env`, which is not the live database). The
hand-off note must say what the site does if the code is deployed before the migration.
