-- Vietnamese wording for catalog text (docs/LANGUAGE_VERSIONS_PLAN.md, phase L2): a
-- category's name and description, a design's title and description, a product's name and
-- description.
--
-- Additive only: one new table. No existing table is altered, no row is changed and nothing
-- is filled in. An absent row or an empty field means "show the English text".
--
-- It is a table of its own (not new columns on Category, Design and CatalogProduct) on
-- purpose: the cart, the checkout and the design pages read those three tables whole, so a
-- new column there would break them on a database where this migration has not run yet.

-- CreateTable
CREATE TABLE "CatalogTextVi" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "rowId" TEXT NOT NULL,
    "name" TEXT,
    "subtitle" TEXT,
    "description" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CatalogTextVi_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CatalogTextVi_kind_rowId_key" ON "CatalogTextVi"("kind", "rowId");
