-- Artwork discovery attributes for multi-facet shop filters and bilingual search
-- (Wave 2 / Phase 2 Step 2a-3 of docs/PHASE2_PLAN.md and TB-MIGRATION-PLAN-2026-12).
--
-- Additive only: one new side-table beside Design. No existing table is altered and no
-- column or row is changed. Colors are suggested by deterministic pixel math (zero AI) and
-- confirmed by an administrator; when this table has not been applied yet, the storefront
-- falls back gracefully to image dimensions and live normalized text search.

-- CreateTable
CREATE TABLE "DesignAttribute" (
    "designId" TEXT NOT NULL,
    "shape" TEXT,
    "artworkColors" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "searchTextNormalized" TEXT NOT NULL DEFAULT '',
    "confirmedBy" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignAttribute_pkey" PRIMARY KEY ("designId"),
    CONSTRAINT "DesignAttribute_shape_check" CHECK ("shape" IS NULL OR "shape" IN ('PORTRAIT', 'LANDSCAPE', 'SQUARE', 'ROUND')),
    CONSTRAINT "DesignAttribute_colors_check" CHECK ("artworkColors" <@ ARRAY['black', 'red', 'gold', 'blue', 'green', 'white', 'earth', 'multicolor']::TEXT[])
);

-- CreateIndex
CREATE INDEX "DesignAttribute_shape_idx" ON "DesignAttribute"("shape");

-- CreateIndex: fast array-containment lookup for artwork-color filtering
CREATE INDEX "DesignAttribute_artworkColors_gin_idx" ON "DesignAttribute" USING GIN ("artworkColors");

-- AddForeignKey
ALTER TABLE "DesignAttribute" ADD CONSTRAINT "DesignAttribute_designId_fkey" FOREIGN KEY ("designId") REFERENCES "Design"("id") ON DELETE CASCADE ON UPDATE CASCADE;
