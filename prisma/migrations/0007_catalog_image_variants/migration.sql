-- Sized files for saved catalog pictures: display widths and a thumbnail for the web, the
-- print original for the administrator, and the pieces of an original being uploaded.
-- Additive only: one new table. CatalogImage (migration 0006) is not changed, and no
-- foreign key is added: rows are removed by the application's own sweeps.

-- CreateTable
CREATE TABLE "CatalogImageVariant" (
    "id" TEXT NOT NULL,
    "imageId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "bucket" INTEGER NOT NULL,
    "objectKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "lossless" BOOLEAN NOT NULL DEFAULT false,
    "dpi" INTEGER,
    "uploadKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CatalogImageVariant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CatalogImageVariant_objectKey_key" ON "CatalogImageVariant"("objectKey");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogImageVariant_imageId_kind_bucket_key" ON "CatalogImageVariant"("imageId", "kind", "bucket");

-- CreateIndex
CREATE INDEX "CatalogImageVariant_kind_createdAt_idx" ON "CatalogImageVariant"("kind", "createdAt");
