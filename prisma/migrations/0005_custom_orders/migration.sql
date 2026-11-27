-- Custom orders (docs/CUSTOM_ORDER_PLAN.md, section 8): requests, private files, references,
-- quotes, deposits, change requests, proofs, an activity log and one settings row.
-- Additive only: one new enum and eleven new tables. No existing table or column is changed.
-- "DesignRequest"."templateId" has no foreign key yet: the DesignTemplate table arrives with 0006.

-- CreateEnum
CREATE TYPE "DesignRequestStatus" AS ENUM ('SUBMITTED', 'AWAITING_DEPOSIT', 'IN_DESIGN', 'DESIGN_READY', 'CHANGE_AWAITING_DEPOSIT', 'APPROVED', 'PAID', 'IN_PRODUCTION', 'SHIPPED', 'DELIVERED', 'DECLINED', 'CANCELLED', 'EXPIRED');

-- CreateTable
CREATE TABLE "DesignRequest" (
    "id" TEXT NOT NULL,
    "requestNumber" TEXT NOT NULL,
    "tier" TEXT NOT NULL,
    "status" "DesignRequestStatus" NOT NULL DEFAULT 'SUBMITTED',
    "customerName" TEXT,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "division" TEXT NOT NULL,
    "occasion" TEXT,
    "catalogVariantId" TEXT,
    "customWidthMm" INTEGER,
    "customHeightMm" INTEGER,
    "sides" TEXT NOT NULL,
    "templateId" TEXT,
    "names" TEXT,
    "eventDate" TEXT,
    "verseId" TEXT,
    "verseText" TEXT,
    "language" TEXT NOT NULL,
    "notes" TEXT,
    "consentRightsAt" TIMESTAMP(3) NOT NULL,
    "consentPhotoAt" TIMESTAMP(3) NOT NULL,
    "consentTermsAt" TIMESTAMP(3) NOT NULL,
    "linkTokenHash" TEXT NOT NULL,
    "linkExpiresAt" TIMESTAMP(3),
    "acceptedQuoteId" TEXT,
    "approvedProofId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "approvedByEmail" TEXT,
    "freeSwapsUsed" INTEGER NOT NULL DEFAULT 0,
    "orderId" TEXT,
    "internalNotes" TEXT,
    "closeReason" TEXT,
    "reminderSentAt" TIMESTAMP(3),
    "clientHash" TEXT,
    "heldAt" TIMESTAMP(3),
    "quoteNeedsReview" BOOLEAN NOT NULL DEFAULT false,
    "fileDeleteTries" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "DesignRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DesignRequestFile" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "replacedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignRequestFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DesignRequestUpload" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "clientHash" TEXT,
    "deleteTries" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "DesignRequestUpload_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DesignRequestReference" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "designId" TEXT,
    "fileId" TEXT,
    "position" INTEGER NOT NULL,

    CONSTRAINT "DesignRequestReference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DesignRequestQuote" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "linesJson" JSONB NOT NULL,
    "totalMinor" BIGINT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "sentAt" TIMESTAMP(3),
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignRequestQuote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DesignRequestPayment" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "quoteId" TEXT,
    "changeId" TEXT,
    "baseMinor" BIGINT NOT NULL,
    "ratePercent" INTEGER NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "stripeCheckoutSessionId" TEXT,
    "providerChargeId" TEXT,
    "termsAcceptedAt" TIMESTAMP(3) NOT NULL,
    "paidAt" TIMESTAMP(3),
    "refundedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignRequestPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DesignRequestChange" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "proofId" TEXT NOT NULL,
    "comment" TEXT NOT NULL,
    "newPhotoId" TEXT,
    "free" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignRequestChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DesignProof" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "side" TEXT NOT NULL DEFAULT 'front',
    "objectKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "imageKind" TEXT NOT NULL DEFAULT 'CONCEPT_RENDER',
    "sentAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignProof_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DesignRequestEvent" (
    "id" TEXT NOT NULL,
    "requestId" TEXT,
    "actor" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignRequestEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomOrderSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "depositsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "depositPercent" INTEGER NOT NULL DEFAULT 10,
    "freePhotoSwaps" INTEGER NOT NULL DEFAULT 1,
    "minWidthMm" INTEGER NOT NULL DEFAULT 76,
    "minHeightMm" INTEGER NOT NULL DEFAULT 76,
    "maxWidthMm" INTEGER NOT NULL DEFAULT 203,
    "maxHeightMm" INTEGER NOT NULL DEFAULT 254,
    "maxReferences" INTEGER NOT NULL DEFAULT 3,
    "unpaidReminderDays" INTEGER NOT NULL DEFAULT 7,
    "unpaidCloseDays" INTEGER NOT NULL DEFAULT 14,
    "notifyFounder" BOOLEAN NOT NULL DEFAULT true,
    "maxUploadsPerDay" INTEGER NOT NULL DEFAULT 400,
    "maxUploadMbPerDay" INTEGER NOT NULL DEFAULT 1000,
    "maxUploadSessionsPerHour" INTEGER NOT NULL DEFAULT 4,
    "maxUploadsPerSession" INTEGER NOT NULL DEFAULT 8,
    "reviewHoldPerDay" INTEGER NOT NULL DEFAULT 20,
    "emergencyStopPerDay" INTEGER NOT NULL DEFAULT 200,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomOrderSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DesignRequest_requestNumber_key" ON "DesignRequest"("requestNumber");

-- CreateIndex
CREATE UNIQUE INDEX "DesignRequest_linkTokenHash_key" ON "DesignRequest"("linkTokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "DesignRequest_acceptedQuoteId_key" ON "DesignRequest"("acceptedQuoteId");

-- CreateIndex
CREATE UNIQUE INDEX "DesignRequest_approvedProofId_key" ON "DesignRequest"("approvedProofId");

-- CreateIndex
CREATE UNIQUE INDEX "DesignRequest_orderId_key" ON "DesignRequest"("orderId");

-- CreateIndex
CREATE INDEX "DesignRequest_status_createdAt_idx" ON "DesignRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "DesignRequest_tier_status_idx" ON "DesignRequest"("tier", "status");

-- CreateIndex
CREATE INDEX "DesignRequest_email_idx" ON "DesignRequest"("email");

-- CreateIndex
CREATE INDEX "DesignRequest_createdAt_idx" ON "DesignRequest"("createdAt");

-- CreateIndex
CREATE INDEX "DesignRequest_clientHash_createdAt_idx" ON "DesignRequest"("clientHash", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DesignRequestFile_objectKey_key" ON "DesignRequestFile"("objectKey");

-- CreateIndex
CREATE INDEX "DesignRequestFile_requestId_purpose_idx" ON "DesignRequestFile"("requestId", "purpose");

-- CreateIndex
CREATE UNIQUE INDEX "DesignRequestUpload_objectKey_key" ON "DesignRequestUpload"("objectKey");

-- CreateIndex
CREATE INDEX "DesignRequestUpload_sessionId_idx" ON "DesignRequestUpload"("sessionId");

-- CreateIndex
CREATE INDEX "DesignRequestUpload_claimedAt_createdAt_idx" ON "DesignRequestUpload"("claimedAt", "createdAt");

-- CreateIndex
CREATE INDEX "DesignRequestUpload_createdAt_idx" ON "DesignRequestUpload"("createdAt");

-- CreateIndex
CREATE INDEX "DesignRequestUpload_clientHash_createdAt_idx" ON "DesignRequestUpload"("clientHash", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DesignRequestReference_fileId_key" ON "DesignRequestReference"("fileId");

-- CreateIndex
CREATE UNIQUE INDEX "DesignRequestReference_requestId_position_key" ON "DesignRequestReference"("requestId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "DesignRequestQuote_requestId_version_key" ON "DesignRequestQuote"("requestId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "DesignRequestPayment_changeId_key" ON "DesignRequestPayment"("changeId");

-- CreateIndex
CREATE UNIQUE INDEX "DesignRequestPayment_stripeCheckoutSessionId_key" ON "DesignRequestPayment"("stripeCheckoutSessionId");

-- CreateIndex
CREATE UNIQUE INDEX "DesignRequestPayment_providerChargeId_key" ON "DesignRequestPayment"("providerChargeId");

-- CreateIndex
CREATE INDEX "DesignRequestPayment_requestId_status_idx" ON "DesignRequestPayment"("requestId", "status");

-- CreateIndex
CREATE INDEX "DesignRequestChange_requestId_createdAt_idx" ON "DesignRequestChange"("requestId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DesignProof_requestId_version_side_key" ON "DesignProof"("requestId", "version", "side");

-- CreateIndex
CREATE INDEX "DesignRequestEvent_requestId_createdAt_idx" ON "DesignRequestEvent"("requestId", "createdAt");

-- AddForeignKey
ALTER TABLE "DesignRequest" ADD CONSTRAINT "DesignRequest_catalogVariantId_fkey" FOREIGN KEY ("catalogVariantId") REFERENCES "CatalogVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignRequest" ADD CONSTRAINT "DesignRequest_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignRequestFile" ADD CONSTRAINT "DesignRequestFile_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "DesignRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignRequestReference" ADD CONSTRAINT "DesignRequestReference_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "DesignRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignRequestReference" ADD CONSTRAINT "DesignRequestReference_designId_fkey" FOREIGN KEY ("designId") REFERENCES "Design"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignRequestQuote" ADD CONSTRAINT "DesignRequestQuote_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "DesignRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignRequestPayment" ADD CONSTRAINT "DesignRequestPayment_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "DesignRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignRequestChange" ADD CONSTRAINT "DesignRequestChange_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "DesignRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignProof" ADD CONSTRAINT "DesignProof_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "DesignRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignRequestEvent" ADD CONSTRAINT "DesignRequestEvent_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "DesignRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;
