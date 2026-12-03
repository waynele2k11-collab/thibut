-- Design help for the admin's keepsake editor (docs/ORDER_AUTOMATION_PLAN.md, AU-3): the
-- background generator's daily limit, its count of runs, and the background concepts kept
-- with a Custom request.
--
-- Additive only: three new tables. No existing table is altered and no row is changed. On a
-- database where this has not run, background generation answers one sentence asking for it
-- and everything else works unchanged.
--
-- Concepts have a table of their own (not a new "purpose" of "DesignRequestFile") on purpose:
-- the customer's order page, the photo swap and the tools read "DesignRequestFile" rows as
-- the customer's photos and references. A concept is admin-only and must never be one of those.

-- CreateTable
CREATE TABLE "DesignHelpSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "dailyRuns" INTEGER NOT NULL DEFAULT 10,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignHelpSettings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DesignHelpSettings_single_row_check" CHECK ("id" = 1),
    CONSTRAINT "DesignHelpSettings_dailyRuns_check" CHECK ("dailyRuns" >= 0 AND "dailyRuns" <= 100)
);

-- CreateTable
CREATE TABLE "DesignHelpRun" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "requestId" TEXT,
    "day" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignHelpRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DesignRequestConcept" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "discardedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignRequestConcept_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DesignHelpRun_day_idx" ON "DesignHelpRun"("day");

-- CreateIndex
CREATE UNIQUE INDEX "DesignRequestConcept_objectKey_key" ON "DesignRequestConcept"("objectKey");

-- CreateIndex
CREATE INDEX "DesignRequestConcept_requestId_createdAt_idx" ON "DesignRequestConcept"("requestId", "createdAt");

-- AddForeignKey
ALTER TABLE "DesignRequestConcept" ADD CONSTRAINT "DesignRequestConcept_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "DesignRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
