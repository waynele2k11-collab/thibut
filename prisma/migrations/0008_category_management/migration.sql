-- Category management in admin: a description, an edit counter and a change time on each
-- category; a table of old addresses that redirect; an append-only change record.
-- Additive only: three new columns with defaults on "Category", two new tables. No row is
-- removed or rewritten. The last statement adds the "Faith & Blessings" subcategory under
-- Living when the database has the Living division and does not have that row yet, so the
-- shop shows the same categories whether or not the keepsake seed was run again.

-- AlterTable
ALTER TABLE "Category" ADD COLUMN "description" TEXT;
ALTER TABLE "Category" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Category" ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "CategorySlugRedirect" (
    "id" TEXT NOT NULL,
    "fromSlug" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CategorySlugRedirect_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CategoryChange" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT,
    "categorySlug" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "adminUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CategoryChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CategorySlugRedirect_fromSlug_key" ON "CategorySlugRedirect"("fromSlug");

-- CreateIndex
CREATE INDEX "CategorySlugRedirect_categoryId_idx" ON "CategorySlugRedirect"("categoryId");

-- CreateIndex
CREATE INDEX "CategoryChange_createdAt_idx" ON "CategoryChange"("createdAt");

-- CreateIndex
CREATE INDEX "CategoryChange_categoryId_idx" ON "CategoryChange"("categoryId");

-- AddForeignKey
ALTER TABLE "CategorySlugRedirect" ADD CONSTRAINT "CategorySlugRedirect_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Data: "Faith & Blessings" under Living, only where it is missing.
INSERT INTO "Category" ("id", "parentId", "slug", "name", "active", "sortOrder", "description")
SELECT
    'c0a80008-0000-4000-8000-00000000fa17',
    living."id",
    'living-faith-blessings',
    'Faith & Blessings',
    true,
    COALESCE((SELECT MAX(child."sortOrder") + 1 FROM "Category" child WHERE child."parentId" = living."id"), 0),
    'Faith subject or symbol, verse, prayer or blessing.'
FROM "Category" living
WHERE living."slug" = 'living'
  AND living."parentId" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Category" existing WHERE existing."slug" = 'living-faith-blessings');
