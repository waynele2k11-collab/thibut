-- Personalized templates (docs/CUSTOM_ORDER_PLAN.md, Phase 2, CO-10).
-- Additive only: three new tables, their indexes and foreign keys, one foreign key on
-- "DesignRequest"."templateId" (the column itself was created, empty, by migration 0005), and
-- five new columns: the photo-change cap on "CustomOrderSettings", and on "DesignRequest" the
-- terms in force when a request was sent plus the admin's extra photo changes. Nothing is
-- removed. The one row change is the clean-up just before the foreign key (see there).
--
-- Deploy order: apply this migration BEFORE the code that uses it goes live. The custom order
-- pages read the new columns, so they fail until it is applied. The catalog keeps working: a
-- design page that cannot read the template tables (they do not exist yet) keeps Buy Now.

-- AlterTable
ALTER TABLE "CustomOrderSettings" ADD COLUMN "maxPhotoSwapsPerOrder" INTEGER NOT NULL DEFAULT 3;

-- AlterTable
ALTER TABLE "DesignRequest" ADD COLUMN "depositPercentAtSubmit" INTEGER,
ADD COLUMN "freePhotoSwapsAtSubmit" INTEGER,
ADD COLUMN "maxPhotoSwapsAtSubmit" INTEGER,
ADD COLUMN "extraPhotoSwaps" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "DesignTemplate" (
    "id" TEXT NOT NULL,
    "designId" TEXT NOT NULL,
    "sides" TEXT NOT NULL DEFAULT 'single',
    "sceneJson" JSONB,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DesignTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DesignTemplateSize" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "catalogVariantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignTemplateSize_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DesignTemplateAsset" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignTemplateAsset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DesignTemplate_designId_key" ON "DesignTemplate"("designId");

-- CreateIndex
CREATE INDEX "DesignTemplate_active_idx" ON "DesignTemplate"("active");

-- CreateIndex
CREATE UNIQUE INDEX "DesignTemplateSize_templateId_catalogVariantId_key" ON "DesignTemplateSize"("templateId", "catalogVariantId");

-- CreateIndex
CREATE INDEX "DesignTemplateSize_catalogVariantId_idx" ON "DesignTemplateSize"("catalogVariantId");

-- CreateIndex
CREATE UNIQUE INDEX "DesignTemplateAsset_objectKey_key" ON "DesignTemplateAsset"("objectKey");

-- CreateIndex
CREATE UNIQUE INDEX "DesignTemplateAsset_templateId_fileName_key" ON "DesignTemplateAsset"("templateId", "fileName");

-- AddForeignKey
ALTER TABLE "DesignTemplate" ADD CONSTRAINT "DesignTemplate_designId_fkey" FOREIGN KEY ("designId") REFERENCES "Design"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignTemplateSize" ADD CONSTRAINT "DesignTemplateSize_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "DesignTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignTemplateSize" ADD CONSTRAINT "DesignTemplateSize_catalogVariantId_fkey" FOREIGN KEY ("catalogVariantId") REFERENCES "CatalogVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignTemplateAsset" ADD CONSTRAINT "DesignTemplateAsset_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "DesignTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Before the foreign key: "templateId" has been a plain text column since migration 0005, and
-- no template table existed, so any value in it points at nothing and would make the
-- constraint fail. Such a value is cleared. No template is lost: there were none.
UPDATE "DesignRequest" SET "templateId" = NULL WHERE "templateId" IS NOT NULL AND "templateId" NOT IN (SELECT "id" FROM "DesignTemplate");

-- AddForeignKey
ALTER TABLE "DesignRequest" ADD CONSTRAINT "DesignRequest_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "DesignTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;
