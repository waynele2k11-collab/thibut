-- Design help: upscaling a generated background (docs/ORDER_AUTOMATION_PLAN.md, AU-3c).
-- The daily limit on AI upscales, and a record of each upscale: which generated image it was
-- made from and which image it made. No picture and nothing about a customer is stored here.
--
-- Additive only: two new tables. No existing table is altered and no row is changed. On a
-- database where this has not run, the Upscale buttons say they need this migration (before
-- anything is sent or counted) and everything else works as before.

-- CreateTable
CREATE TABLE "DesignHelpUpscaleSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "dailyAiUpscales" INTEGER NOT NULL DEFAULT 10,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignHelpUpscaleSettings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DesignHelpUpscaleSettings_single_row_check" CHECK ("id" = 1),
    CONSTRAINT "DesignHelpUpscaleSettings_dailyAiUpscales_check" CHECK ("dailyAiUpscales" >= 0 AND "dailyAiUpscales" <= 100)
);

-- CreateTable
CREATE TABLE "DesignHelpUpscale" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "sourceKind" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "requestId" TEXT,
    "model" TEXT,
    "sourceWidth" INTEGER NOT NULL,
    "sourceHeight" INTEGER NOT NULL,
    "resultKind" TEXT,
    "resultId" TEXT,
    "resultWidth" INTEGER,
    "resultHeight" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignHelpUpscale_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DesignHelpUpscale_mode_check" CHECK ("mode" IN ('ai', 'free')),
    CONSTRAINT "DesignHelpUpscale_sourceKind_check" CHECK ("sourceKind" IN ('concept', 'temp'))
);

-- CreateIndex
CREATE INDEX "DesignHelpUpscale_day_mode_idx" ON "DesignHelpUpscale"("day", "mode");

-- CreateIndex
CREATE INDEX "DesignHelpUpscale_sourceId_idx" ON "DesignHelpUpscale"("sourceId");
