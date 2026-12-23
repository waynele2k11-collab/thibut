-- Artist self-serve work submissions and moderation queue (Wave 1 / Phase 2 Stage B of
-- docs/PHASE2_PLAN.md and TB-MIGRATION-PLAN-2026-12): an invited artist creates drafts in
-- /studio/works, uploads a private original artwork and a private hand-made proof picture,
-- accepts the hand-made & non-exclusive work declaration, and submits for founder review.
--
-- Additive only: two new tables. No existing table is altered and no existing Design row is
-- mutated in place (INV-001). Originals and proof pictures live strictly in private storage
-- and are never sent to an AI service.
--
-- On a database where this has not run, /studio/works says work submissions are not open yet,
-- admin names migration 0026, and the storefront and rest of the studio run unchanged.

-- CreateTable: one work submission by an invited artist.
CREATE TABLE "ArtistWorkSubmission" (
    "id" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "title" TEXT NOT NULL,
    "titleVi" TEXT,
    "description" TEXT,
    "descriptionVi" TEXT,
    "styleIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "specialtyIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "requestedMediaCodes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "artworkObjectKey" TEXT,
    "artworkMimeType" TEXT,
    "artworkSha256" TEXT,
    "artworkWidth" INTEGER,
    "artworkHeight" INTEGER,
    "artworkBytes" INTEGER,
    "proofObjectKey" TEXT,
    "proofMimeType" TEXT,
    "proofSha256" TEXT,
    "proofBytes" INTEGER,
    "declarationVersion" TEXT,
    "declarationAcceptedAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "designId" TEXT,
    "withdrawnAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArtistWorkSubmission_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ArtistWorkSubmission_status_check" CHECK ("status" IN ('DRAFT', 'SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED', 'DECLINED', 'WITHDRAWN')),
    CONSTRAINT "ArtistWorkSubmission_revision_check" CHECK ("revision" >= 1)
);

-- CreateTable: append-only audit trail for every state transition and upload on a submission.
CREATE TABLE "ArtistWorkSubmissionEvent" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "actorKind" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArtistWorkSubmissionEvent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ArtistWorkSubmissionEvent_kind_check" CHECK ("kind" IN ('CREATED', 'UPDATED', 'ARTWORK_UPLOADED', 'PROOF_UPLOADED', 'SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED', 'DECLINED', 'WITHDRAWN')),
    CONSTRAINT "ArtistWorkSubmissionEvent_actorKind_check" CHECK ("actorKind" IN ('ARTIST', 'ADMIN'))
);

-- CreateIndex: at most one submission linked to any given Design row.
CREATE UNIQUE INDEX "ArtistWorkSubmission_designId_key" ON "ArtistWorkSubmission"("designId");

-- CreateIndex
CREATE INDEX "ArtistWorkSubmission_creatorId_updatedAt_idx" ON "ArtistWorkSubmission"("creatorId", "updatedAt");

-- CreateIndex
CREATE INDEX "ArtistWorkSubmission_status_submittedAt_idx" ON "ArtistWorkSubmission"("status", "submittedAt");

-- CreateIndex
CREATE INDEX "ArtistWorkSubmission_creatorId_status_idx" ON "ArtistWorkSubmission"("creatorId", "status");

-- CreateIndex
CREATE INDEX "ArtistWorkSubmissionEvent_submissionId_createdAt_idx" ON "ArtistWorkSubmissionEvent"("submissionId", "createdAt");

-- AddForeignKey
ALTER TABLE "ArtistWorkSubmission" ADD CONSTRAINT "ArtistWorkSubmission_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArtistWorkSubmission" ADD CONSTRAINT "ArtistWorkSubmission_designId_fkey" FOREIGN KEY ("designId") REFERENCES "Design"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArtistWorkSubmissionEvent" ADD CONSTRAINT "ArtistWorkSubmissionEvent_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "ArtistWorkSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;
