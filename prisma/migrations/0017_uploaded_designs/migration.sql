-- Uploaded designs: "New Buy Now design from an image" (docs/CUSTOM_ORDER_PLAN.md,
-- "As built: Buy Now design by upload"). For a design whose picture is an uploaded artwork:
-- who confirmed the right to sell it and when, and which sizes of its product can be bought
-- (the sizes its print file has enough pixels and the right shape for, or the ones the
-- administrator switched on). And a history line for each upload, replacement and change of sizes.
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
    "forcedVariantIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sizesChosen" BOOLEAN NOT NULL DEFAULT false,
    "sourceWidth" INTEGER,
    "sourceHeight" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignUpload_pkey" PRIMARY KEY ("designId")
);

-- CreateTable
CREATE TABLE "DesignUploadEvent" (
    "id" TEXT NOT NULL,
    "designId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "imageId" TEXT,
    "rightsText" TEXT,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignUploadEvent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DesignUploadEvent_kind_check" CHECK ("kind" IN ('CREATED', 'REPLACED', 'SIZES'))
);

-- CreateIndex
CREATE INDEX "DesignUploadEvent_designId_createdAt_idx" ON "DesignUploadEvent"("designId", "createdAt");
