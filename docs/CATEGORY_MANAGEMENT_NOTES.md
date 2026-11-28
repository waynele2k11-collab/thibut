# Category management: rules, deploy order and hand test

As built after the fixes to `CATEGORY_MANAGEMENT_REVIEW.md`. The database is the source
of truth for categories; `src/lib/catalog/divisions.ts` is only the reference set.

## Deploy order

**Apply migration 0008 first, then deploy the code.**

1. `npx prisma generate`
2. `node --env-file=.env.local node_modules/prisma/build/index.js migrate deploy`
3. Optional, safe to repeat: `node --env-file=.env.local --import ./scripts/test-loader.mjs scripts/seed-keepsakes.ts`
4. Delete the `.next` folder and restart the dev server (locally), or deploy (production).

If the code does reach a database without 0008, the shop still works: categories are
read from the older columns (no admin descriptions, reference text instead), old
addresses do not redirect, and one fixed line is logged about once a minute. The admin
Categories page and the seed do need the migration.

`launch:check` has no warning for pending migrations: it cannot know which migrations a
database has without asking the database, and that script makes no database call.

## Rules

- **Three collections, fixed.** They can be renamed, described, hidden and reordered,
  not added or deleted.
- **Listing rule.** A design whose category or collection is hidden is not listed on the
  home page, collection and category pages, or the reference picker of the custom
  request form (`LISTED_CATEGORY_WHERE`). Its own page stays reachable and it can still
  be bought, so open orders and shared links keep working; its breadcrumb and back link
  go to the home page. The sitemap lists categories only, from the same tree.
- **All collections hidden.** The home page leaves the collections section out and
  shows the rest.
- **Custom request.** The occasion is checked on the server against the live tree, the
  same one the form is drawn from. The built-in list is used only when the database
  cannot be read. A form left open while categories changed gets "The list of occasions
  changed while this form was open…" (the form posts a fingerprint of the list it was
  drawn with, not a category id and version: the form holds no single category).
- **Descriptions.** `null` means never set: the reference text is shown. An empty text
  saved in admin is stored as `""` and stays empty; neither the reader nor the seed
  refills it. No extra column was needed.
- **Addresses.** Made from the name (Vietnamese and full-width letters handled), never
  the name of a collection or of another page of the shop (`RESERVED_SEGMENTS`); an
  automatic address skips those, a typed one is refused with a message. An old address
  redirects to the new one.
- **Move designs.** Two steps: choose a target (none is preselected), then a
  confirmation that names both categories and the number of designs and needs a tick.
  The change record lists the moved design ids. There is no "Undo last move": to
  reverse one, move those designs back in Catalog, Designs using the ids in the record
  (a one-click undo would also have to cope with designs edited since, so it was left out).
- **Delete.** Only an empty category. The check for designs and custom requests and the
  delete run in one serializable transaction: a design or request filed at the same
  moment makes the delete fail ("try again") instead of losing its category.
- **Seed.** Installs the reference categories of a collection once per database and
  records it as a `SEED_INSTALLED` row in the change record. After that it never creates
  a category there again, so a collection emptied on purpose stays empty. A seeded
  design whose category moved is found through the redirect; if the category was
  deleted the design is seeded without one. The seed never stops over a category.
- **Database error.** If the category tables cannot be read, the shop shows the built-in
  list and logs one fixed line. This is intended.

## Hand test (after the commands above)

1. Admin, Catalog, Categories: add "Lễ Vu Quy" under Personal. Open the custom request
   form, choose it, send the request: accepted.
2. Hide Memorial. Its page is not found, its designs are gone from the home and Personal
   pages and from the request form; a design's own page still opens, can be added to the
   cart, and its back link goes home. Show it again.
3. Clear a category's description and save: the category page shows no description, and
   it stays empty after running the seed again.
4. Try the addresses `living` and `cart`: both refused with a clear message.
5. Change an address: the old one redirects.
6. Move designs: no target preselected; the confirmation shows both names and the count;
   without the tick nothing moves; afterwards the change record lists the design ids.
7. Delete a category with designs: refused. Empty it, delete: gone, and the seed does
   not bring it back.
8. Open the request form, hide the chosen occasion in another tab, submit: "reload" message.
9. Hide all three collections: the home page shows no collections section and no error.
