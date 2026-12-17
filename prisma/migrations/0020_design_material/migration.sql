-- How a design is made: its material and finish (founder's decision, 17 December 2026).
-- A piece is made one of three ways, depending on the design: cast resin, clear acrylic with
-- a UV print, or clear acrylic engraved. The shop used to say every piece is resin.
--
-- Additive only: one new table. No existing table is altered and no row is changed. A design
-- without a row here is "not set", and its page says the material and finish are confirmed
-- before making, so every design that exists today keeps working unchanged.
--
-- It is a table of its own (not a new column on "Design") on purpose: the shop, the cart,
-- checkout and the admin read "Design" rows whole, so a new column there would break all of
-- them on a database where this migration has not run yet.
--
-- The three values are the codes in src/lib/catalog/materialFinish.ts.

-- CreateTable
CREATE TABLE "DesignMaterial" (
    "designId" TEXT NOT NULL,
    "materialFinish" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignMaterial_pkey" PRIMARY KEY ("designId"),
    CONSTRAINT "DesignMaterial_materialFinish_check" CHECK ("materialFinish" IN ('RESIN', 'ACRYLIC_UV_PRINT', 'ACRYLIC_ENGRAVED'))
);

-- AddForeignKey
ALTER TABLE "DesignMaterial" ADD CONSTRAINT "DesignMaterial_designId_fkey" FOREIGN KEY ("designId") REFERENCES "Design"("id") ON DELETE CASCADE ON UPDATE CASCADE;
