-- Personalized templates (docs/CUSTOM_ORDER_PLAN.md, Phase 2, CO-10).
-- Additive only: three new tables, their indexes and foreign keys, and one foreign key on
-- "DesignRequest"."templateId" (the column itself was created, empty, by migration 0005). No existing row is changed and nothing is removed.
--
-- Deploy order: apply this migration BEFORE the code that uses it goes live. If the code does
-- go live first, the storefront keeps working: a design whose template cannot be read simply
-- keeps its Buy Now button.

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

-- AddForeignKey
ALTER TABLE "DesignRequest" ADD CONSTRAINT "DesignRequest_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "DesignTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;
