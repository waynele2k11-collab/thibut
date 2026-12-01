-- Catalog images kept in private storage (samples saved from the Admin Studio).
-- Additive only: one new table, no change to an existing table.

-- CreateTable
CREATE TABLE "CatalogImage" (
    "id" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "designId" TEXT,
    "saveKey" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CatalogImage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CatalogImage_objectKey_key" ON "CatalogImage"("objectKey");

-- CreateIndex
CREATE INDEX "CatalogImage_designId_idx" ON "CatalogImage"("designId");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogImage_saveKey_key" ON "CatalogImage"("saveKey");

-- CreateIndex
CREATE INDEX "CatalogImage_deletedAt_createdAt_idx" ON "CatalogImage"("deletedAt", "createdAt");
