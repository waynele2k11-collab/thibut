-- Design help: the image service behind "Generate background" (docs/ORDER_AUTOMATION_PLAN.md,
-- AU-3b). Google's Nano Banana joins fal; the admin chooses the service and Google's image
-- size, and each counted run writes down what it used so its cost can be reckoned.
--
-- Additive only: two new tables. No existing table is altered and no row is changed. On a
-- database where this has not run, generation works as "Automatic" at 2K, the two settings
-- cannot be saved (the page says so), and runs are counted without their detail.

-- CreateTable
CREATE TABLE "DesignHelpImageSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "provider" TEXT NOT NULL DEFAULT 'auto',
    "imageSize" TEXT NOT NULL DEFAULT '2K',
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignHelpImageSettings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DesignHelpImageSettings_single_row_check" CHECK ("id" = 1),
    CONSTRAINT "DesignHelpImageSettings_provider_check" CHECK ("provider" IN ('auto', 'google', 'fal')),
    CONSTRAINT "DesignHelpImageSettings_imageSize_check" CHECK ("imageSize" IN ('1K', '2K', '4K'))
);

-- CreateTable
CREATE TABLE "DesignHelpRunDetail" (
    "runId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "imageSize" TEXT,
    "callsAccepted" INTEGER NOT NULL,
    "callsTimedOut" INTEGER NOT NULL DEFAULT 0,
    "imagesMade" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignHelpRunDetail_pkey" PRIMARY KEY ("runId")
);
