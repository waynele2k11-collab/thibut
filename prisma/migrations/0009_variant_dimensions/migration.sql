-- Real sizes for catalog variants: the width and height of the piece in whole millimetres,
-- shorter side first, shown beside the size name ("Small · 4 × 4 in (10 × 10 cm)").
-- Additive only: two nullable columns. No row is removed and no existing value is rewritten.
--
-- The last four statements give the shop's four standard keepsake sizes their dimensions
-- (4 × 4 in, 4 × 6 in, 6 × 8 in, 8 × 10 in). Each one touches a row only while BOTH columns
-- are still empty, so a size an administrator has already measured is never changed, and
-- running the keepsake seed again changes nothing either. The tabletop and the custom-size
-- variant get no dimensions.

-- AlterTable
ALTER TABLE "CatalogVariant" ADD COLUMN "widthMm" INTEGER;
ALTER TABLE "CatalogVariant" ADD COLUMN "heightMm" INTEGER;

-- Standard keepsake sizes (only where nothing is stored yet)
UPDATE "CatalogVariant" SET "widthMm" = 102, "heightMm" = 102 WHERE "sku" = 'resin-keepsake-rectangle-small' AND "widthMm" IS NULL AND "heightMm" IS NULL;
UPDATE "CatalogVariant" SET "widthMm" = 102, "heightMm" = 152 WHERE "sku" = 'resin-keepsake-rectangle-medium' AND "widthMm" IS NULL AND "heightMm" IS NULL;
UPDATE "CatalogVariant" SET "widthMm" = 152, "heightMm" = 203 WHERE "sku" = 'resin-keepsake-rectangle-large' AND "widthMm" IS NULL AND "heightMm" IS NULL;
UPDATE "CatalogVariant" SET "widthMm" = 203, "heightMm" = 254 WHERE "sku" = 'resin-keepsake-rectangle-extra-large' AND "widthMm" IS NULL AND "heightMm" IS NULL;
