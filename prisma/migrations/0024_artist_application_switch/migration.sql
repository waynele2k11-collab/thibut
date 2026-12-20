-- "Accept artist applications": a switch for the public form at /artists/apply (review of
-- stage A1 of the artist area, finding L4; founder's plan in docs/PHASE2_PLAN.md).
--
-- On or off, chosen by the admin, kept once per environment (production, preview,
-- development) so that a save made on one never changes another, even on a shared database;
-- and a history of every change. The same shape as the online payments switch (0018).
--
-- Additive only: two new tables. No existing table is altered and no row is changed. On a
-- database where this has not run, applications are OPEN as before (the switch's default) and
-- the admin page says the migration is needed before the switch can be saved.

-- CreateTable
CREATE TABLE "ArtistApplicationSettings" (
    "environment" TEXT NOT NULL,
    "open" BOOLEAN NOT NULL DEFAULT true,
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArtistApplicationSettings_pkey" PRIMARY KEY ("environment"),
    CONSTRAINT "ArtistApplicationSettings_environment_check" CHECK ("environment" IN ('production', 'preview', 'development'))
);

-- CreateTable
CREATE TABLE "ArtistApplicationSettingsChange" (
    "id" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "fromOpen" BOOLEAN NOT NULL,
    "toOpen" BOOLEAN NOT NULL,
    "adminId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArtistApplicationSettingsChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ArtistApplicationSettingsChange_environment_createdAt_idx" ON "ArtistApplicationSettingsChange"("environment", "createdAt");
