-- Nine subcategories under Living, added by the founder on 15 December 2026 (the Bàn Thờ
-- group). Data only: no table or column changes, and no existing row is changed.
-- Like "Faith & Blessings" in migration 0008: a row is added only when the database has the
-- Living division and the address is free (not in use, and not an old address that
-- redirects). A fresh database has no Living row yet, so this adds nothing there and the
-- keepsake seed installs the same nine from src/lib/catalog/divisions.ts.
-- It runs once, so a category the administrator later deletes stays deleted.
-- Vietnamese names: src/lib/catalog/vietnameseReference.ts (shown as the fallback, and
-- stored by the keepsake seed or scripts/fill-vietnamese-text.ts).

INSERT INTO "Category" ("id", "parentId", "slug", "name", "active", "sortOrder", "description")
SELECT
    added."id",
    living."id",
    added."slug",
    added."name",
    true,
    COALESCE((SELECT MAX(child."sortOrder") FROM "Category" child WHERE child."parentId" = living."id"), -1) + added."position",
    added."description"
FROM "Category" living
CROSS JOIN (VALUES
    ('c0a80019-0000-4000-8000-000000000001', 'living-memorial-portraits', 'Memorial Portraits', 1, 'Portrait photo, name, dates, a line of remembrance.'),
    ('c0a80019-0000-4000-8000-000000000002', 'living-ancestral-altars', 'Ancestral Altars', 2, 'Altar size and placement, family tradition, wood and finish.'),
    ('c0a80019-0000-4000-8000-000000000003', 'living-buddhist-altars', 'Buddhist Altars', 3, 'Altar size and placement, statue or image, wood and finish.'),
    ('c0a80019-0000-4000-8000-000000000004', 'living-catholic-altars', 'Catholic Altars', 4, 'Altar size and placement, crucifix, statue or image, wood and finish.'),
    ('c0a80019-0000-4000-8000-000000000005', 'living-incense-burners', 'Incense Burners', 5, 'Material, size, pattern, the altar it will sit on.'),
    ('c0a80019-0000-4000-8000-000000000006', 'living-flower-vases', 'Flower Vases', 6, 'Material, height, pattern, single or pair.'),
    ('c0a80019-0000-4000-8000-000000000007', 'living-altar-lamps', 'Altar Lamps', 7, 'Style, size, candle or electric, single or pair.'),
    ('c0a80019-0000-4000-8000-000000000008', 'living-altar-sets', 'Altar Sets', 8, 'Altar size, pieces wanted, material, pattern.'),
    ('c0a80019-0000-4000-8000-000000000009', 'living-altar-accessories', 'Altar Accessories', 9, 'Item, size, material, the altar it is for.')
) AS added("id", "slug", "name", "position", "description")
WHERE living."slug" = 'living'
  AND living."parentId" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Category" existing WHERE existing."slug" = added."slug")
  AND NOT EXISTS (SELECT 1 FROM "CategorySlugRedirect" moved WHERE moved."fromSlug" = added."slug");
