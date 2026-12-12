-- Uploaded designs: "New Buy Now design from an image" (docs/CUSTOM_ORDER_PLAN.md,
-- "As built: Buy Now design by upload"). For a design whose picture is an uploaded artwork:
-- which stored picture it shows, and for each size of its product whether it can be bought
-- and how the artwork sits on it ("sizes": whole with a margin, or filling the piece with
-- its edges trimmed). And a history table: one row for every tick of the rights sentence
-- (who, when, the sentence, for which picture), one for each replacement and each change of
-- sizes. History rows are only ever added.
--
-- Additive only: two new tables. No existing table is altered and no row is changed. On a
-- database where this has not run, the upload form says it needs this migration (before
-- anything is stored) and everything else works as before.

-- CreateTable
CREATE TABLE "DesignUpload" (
    "designId" TEXT NOT NULL,
    "imageId" TEXT NOT NULL,
    "rightsBy" TEXT NOT NULL,
    "rightsText" TEXT NOT NULL,
    "rightsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "offeredVariantIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sizes" JSONB NOT NULL DEFAULT '[]',
    "sourceWidth" INTEGER,
    "sourceHeight" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignUpload_pkey" PRIMARY KEY ("designId")
);

-- CreateTable
CREATE TABLE "DesignUploadEvent" (
    "id" TEXT NOT NULL,
    "designId" TEXT,
    "kind" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "imageId" TEXT,
    "rightsText" TEXT,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignUploadEvent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DesignUploadEvent_kind_check" CHECK ("kind" IN ('RIGHTS', 'REPLACED', 'SIZES'))
);

-- CreateIndex
CREATE INDEX "DesignUploadEvent_designId_createdAt_idx" ON "DesignUploadEvent"("designId", "createdAt");

-- CreateIndex
CREATE INDEX "DesignUploadEvent_imageId_idx" ON "DesignUploadEvent"("imageId");
