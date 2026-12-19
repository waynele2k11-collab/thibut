-- Artist profiles (step 2a-2 of docs/PHASE2_PLAN.md, founder's decisions of 19 December 2026).
-- Thi Bút carries hand-made work by Vietnamese artists: each artist has a public profile, and
-- each of their designs says who made it and that it was made by hand.
--
-- Additive only: two new tables. No existing table is altered and no row is changed. An
-- artist is a CreatorProfile (unchanged) with a row in "ArtistDetail"; a design made by an
-- artist is a Design (unchanged) with a row in "DesignProvenance". A database without these
-- tables shows the shop exactly as before: no artist, no byline, no hand-made mark.
--
-- "taxFormOnFile" and "payoutNote" are the shop's own notes and are read by admin pages only.
-- "proofObjectKey" names a private file; no public route reads it.
-- The codes are the ones in src/lib/artists/artist.ts.

-- CreateTable
CREATE TABLE "ArtistDetail" (
    "creatorId" TEXT NOT NULL,
    "displayNameVi" TEXT,
    "bioVi" TEXT,
    "artStyles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "country" TEXT,
    "city" TEXT,
    "websiteUrl" TEXT,
    "links" JSONB NOT NULL DEFAULT '[]',
    "picturePath" TEXT,
    "visible" BOOLEAN NOT NULL DEFAULT false,
    "handMadeAgreedAt" TIMESTAMP(3),
    "handMadeAgreementVersion" TEXT,
    "taxFormOnFile" BOOLEAN NOT NULL DEFAULT false,
    "payoutNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArtistDetail_pkey" PRIMARY KEY ("creatorId"),
    CONSTRAINT "ArtistDetail_artStyles_check" CHECK ("artStyles" <@ ARRAY['CALLIGRAPHY', 'ART', 'ILLUSTRATION']::TEXT[]),
    -- An artist is shown only after the hand-made confirmation is recorded.
    CONSTRAINT "ArtistDetail_visible_check" CHECK ("visible" = false OR "handMadeAgreedAt" IS NOT NULL)
);

-- CreateTable
CREATE TABLE "DesignProvenance" (
    "designId" TEXT NOT NULL,
    "artStyle" TEXT,
    "handMadeKind" TEXT NOT NULL DEFAULT 'HAND_ARTWORK_REPRODUCED',
    "proofObjectKey" TEXT,
    "proofMimeType" TEXT,
    "proofSha256" TEXT,
    "proofUploadedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignProvenance_pkey" PRIMARY KEY ("designId"),
    CONSTRAINT "DesignProvenance_artStyle_check" CHECK ("artStyle" IS NULL OR "artStyle" IN ('CALLIGRAPHY', 'ART', 'ILLUSTRATION')),
    CONSTRAINT "DesignProvenance_handMadeKind_check" CHECK ("handMadeKind" IN ('HAND_ARTWORK_REPRODUCED', 'HAND_OBJECT'))
);

-- AddForeignKey
ALTER TABLE "ArtistDetail" ADD CONSTRAINT "ArtistDetail_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignProvenance" ADD CONSTRAINT "DesignProvenance_designId_fkey" FOREIGN KEY ("designId") REFERENCES "Design"("id") ON DELETE CASCADE ON UPDATE CASCADE;
