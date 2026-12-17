-- Design help: generated backgrounds of runs that belong to no Custom request
-- (docs/ORDER_AUTOMATION_PLAN.md, AU-3b fixes). Each is stored once, privately, and read by
-- the admin who made it through an admin-only route, so images no longer travel inside the
-- answer of the run. They are deleted on Discard, when a later set replaces them, and by
-- "Delete expired files" once older than 24 hours. Nothing about a customer is in this table.
--
-- Additive only: one new table. No existing table is altered and no row is changed. On a
-- database where this has not run, a run without a Custom request says it needs this
-- migration (before the image service is called); runs for a Custom request work as before.

-- CreateTable
CREATE TABLE "DesignHelpTempImage" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignHelpTempImage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DesignHelpTempImage_objectKey_key" ON "DesignHelpTempImage"("objectKey");

-- CreateIndex
CREATE INDEX "DesignHelpTempImage_adminId_createdAt_idx" ON "DesignHelpTempImage"("adminId", "createdAt");

-- CreateIndex
CREATE INDEX "DesignHelpTempImage_createdAt_idx" ON "DesignHelpTempImage"("createdAt");
