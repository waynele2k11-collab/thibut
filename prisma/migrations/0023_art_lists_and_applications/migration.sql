-- Stage A1 of the artist area (docs/PHASE2_PLAN.md, founder's decisions of 20 December 2026).
--
-- 1. Two lists the administrator manages: art STYLES (calligraphy, painting, illustration)
--    and SPECIALTIES (wall art, t-shirt design, logo and signage). An artist can have
--    several of each, and so can a work: a t-shirt design can be an illustration with
--    calligraphy.
-- 2. Applications from artists (the public form at /artists/apply) and their private
--    sample pictures. Nothing in these two tables is ever public.
--
-- Additive only: eight new tables. No existing table is altered and no existing row is
-- changed. In particular the two columns of migration 0021 that hold the three fixed style
-- codes ("ArtistDetail"."artStyles" and "DesignProvenance"."artStyle") and their CHECKs stay
-- exactly as they are: the code keeps writing the matching code there for the three styles
-- that have one (CALLIGRAPHY = calligraphy, ART = painting, ILLUSTRATION = illustration) and
-- nothing for any other style, so code older than this migration still reads valid values.
-- The lists below are what the site reads from now on.
--
-- Without this migration the site works as before: the shop shows artists without styles,
-- the Artists page has no filter and the application form says it is not open yet.

-- CreateTable
CREATE TABLE "ArtStyleOption" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameVi" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArtStyleOption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ArtSpecialtyOption" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameVi" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArtSpecialtyOption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ArtistStyle" (
    "creatorId" TEXT NOT NULL,
    "styleId" TEXT NOT NULL,

    CONSTRAINT "ArtistStyle_pkey" PRIMARY KEY ("creatorId", "styleId")
);

-- CreateTable
CREATE TABLE "ArtistSpecialty" (
    "creatorId" TEXT NOT NULL,
    "specialtyId" TEXT NOT NULL,

    CONSTRAINT "ArtistSpecialty_pkey" PRIMARY KEY ("creatorId", "specialtyId")
);

-- CreateTable
CREATE TABLE "DesignStyle" (
    "designId" TEXT NOT NULL,
    "styleId" TEXT NOT NULL,

    CONSTRAINT "DesignStyle_pkey" PRIMARY KEY ("designId", "styleId")
);

-- CreateTable
CREATE TABLE "DesignSpecialty" (
    "designId" TEXT NOT NULL,
    "specialtyId" TEXT NOT NULL,

    CONSTRAINT "DesignSpecialty_pkey" PRIMARY KEY ("designId", "specialtyId")
);

-- CreateTable
CREATE TABLE "ArtistApplication" (
    "id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "city" TEXT,
    "country" TEXT,
    "bio" TEXT,
    "websiteUrl" TEXT,
    "links" JSONB NOT NULL DEFAULT '[]',
    "styleIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "specialtyIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "locale" TEXT NOT NULL DEFAULT 'en',
    "consentVersion" TEXT NOT NULL,
    "consentSentences" JSONB NOT NULL DEFAULT '[]',
    "consentAt" TIMESTAMP(3) NOT NULL,
    "clientHash" TEXT,
    "declineNote" TEXT,
    "decidedAt" TIMESTAMP(3),
    "approvedCreatorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArtistApplication_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ArtistApplication_status_check" CHECK ("status" IN ('NEW', 'APPROVED', 'DECLINED', 'SPAM')),
    CONSTRAINT "ArtistApplication_locale_check" CHECK ("locale" IN ('en', 'vi'))
);

-- CreateTable
CREATE TABLE "ArtistApplicationImage" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArtistApplicationImage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ArtStyleOption_slug_key" ON "ArtStyleOption"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "ArtSpecialtyOption_slug_key" ON "ArtSpecialtyOption"("slug");

-- CreateIndex
CREATE INDEX "ArtistStyle_styleId_idx" ON "ArtistStyle"("styleId");

-- CreateIndex
CREATE INDEX "ArtistSpecialty_specialtyId_idx" ON "ArtistSpecialty"("specialtyId");

-- CreateIndex
CREATE INDEX "DesignStyle_styleId_idx" ON "DesignStyle"("styleId");

-- CreateIndex
CREATE INDEX "DesignSpecialty_specialtyId_idx" ON "DesignSpecialty"("specialtyId");

-- CreateIndex
CREATE INDEX "ArtistApplication_status_createdAt_idx" ON "ArtistApplication"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ArtistApplication_email_createdAt_idx" ON "ArtistApplication"("email", "createdAt");

-- CreateIndex
CREATE INDEX "ArtistApplication_clientHash_createdAt_idx" ON "ArtistApplication"("clientHash", "createdAt");

-- CreateIndex
CREATE INDEX "ArtistApplication_createdAt_idx" ON "ArtistApplication"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ArtistApplicationImage_objectKey_key" ON "ArtistApplicationImage"("objectKey");

-- CreateIndex
CREATE INDEX "ArtistApplicationImage_applicationId_idx" ON "ArtistApplicationImage"("applicationId");

-- AddForeignKey
ALTER TABLE "ArtistStyle" ADD CONSTRAINT "ArtistStyle_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArtistStyle" ADD CONSTRAINT "ArtistStyle_styleId_fkey" FOREIGN KEY ("styleId") REFERENCES "ArtStyleOption"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArtistSpecialty" ADD CONSTRAINT "ArtistSpecialty_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArtistSpecialty" ADD CONSTRAINT "ArtistSpecialty_specialtyId_fkey" FOREIGN KEY ("specialtyId") REFERENCES "ArtSpecialtyOption"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignStyle" ADD CONSTRAINT "DesignStyle_designId_fkey" FOREIGN KEY ("designId") REFERENCES "Design"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignStyle" ADD CONSTRAINT "DesignStyle_styleId_fkey" FOREIGN KEY ("styleId") REFERENCES "ArtStyleOption"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignSpecialty" ADD CONSTRAINT "DesignSpecialty_designId_fkey" FOREIGN KEY ("designId") REFERENCES "Design"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignSpecialty" ADD CONSTRAINT "DesignSpecialty_specialtyId_fkey" FOREIGN KEY ("specialtyId") REFERENCES "ArtSpecialtyOption"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArtistApplication" ADD CONSTRAINT "ArtistApplication_approvedCreatorId_fkey" FOREIGN KEY ("approvedCreatorId") REFERENCES "CreatorProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArtistApplicationImage" ADD CONSTRAINT "ArtistApplicationImage_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "ArtistApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The starting lists (the founder edits them in admin afterwards). Written once: a value
-- that is already there, by id or by address word, is left as it is.
INSERT INTO "ArtStyleOption" ("id", "slug", "nameEn", "nameVi", "sortOrder") VALUES
    ('style-calligraphy', 'calligraphy', 'Calligraphy', 'Thư pháp', 10),
    ('style-painting', 'painting', 'Painting', 'Tranh', 20),
    ('style-illustration', 'illustration', 'Illustration', 'Minh họa', 30)
ON CONFLICT DO NOTHING;

INSERT INTO "ArtSpecialtyOption" ("id", "slug", "nameEn", "nameVi", "sortOrder") VALUES
    ('specialty-wall-art', 'wall-art', 'Wall art', 'Tranh treo tường', 10),
    ('specialty-t-shirt-design', 't-shirt-design', 'T-shirt design', 'Thiết kế áo thun', 20),
    ('specialty-logo-and-signage', 'logo-and-signage', 'Logo and signage', 'Logo và bảng hiệu', 30)
ON CONFLICT DO NOTHING;

-- What migration 0021's columns already say is carried over to the lists. The old columns
-- are read here and left untouched.
INSERT INTO "ArtistStyle" ("creatorId", "styleId")
SELECT d."creatorId", s."id"
FROM "ArtistDetail" d
CROSS JOIN LATERAL unnest(d."artStyles") AS code
JOIN "ArtStyleOption" s ON s."slug" = CASE code
    WHEN 'CALLIGRAPHY' THEN 'calligraphy'
    WHEN 'ART' THEN 'painting'
    WHEN 'ILLUSTRATION' THEN 'illustration'
END
ON CONFLICT DO NOTHING;

INSERT INTO "DesignStyle" ("designId", "styleId")
SELECT p."designId", s."id"
FROM "DesignProvenance" p
JOIN "ArtStyleOption" s ON s."slug" = CASE p."artStyle"
    WHEN 'CALLIGRAPHY' THEN 'calligraphy'
    WHEN 'ART' THEN 'painting'
    WHEN 'ILLUSTRATION' THEN 'illustration'
END
WHERE p."artStyle" IS NOT NULL
ON CONFLICT DO NOTHING;
