-- The artist studio (stage A2 of the artist area; founder's decisions of 20 December 2026 in
-- docs/PHASE2_PLAN.md): an invited artist signs in with a one-time code sent by email and
-- manages their own profile, which the administrator approves before it is public.
--
-- Additive only: seven new tables. No existing table is altered and no row is changed. An
-- artist's User row stays exactly as migration 0021 made it (no email, CLOSED, no role): the
-- studio does not use the User table to sign anyone in, so nothing that reads User can ever
-- take an artist for a signed-in person, least of all for the administrator.
--
-- Changed in place on 20 December 2026, before it was applied anywhere (fixes after the
-- independent review of stage A2): "ArtistStudioAccess" gained the three "signInLock…"
-- columns (a pause of sign-in after three codes used up by wrong tries), "ArtistProfileChange"
-- gained "revision" (a decision lands only on the proposal that was reviewed), and
-- "ArtistConfirmationWithdrawal" and one index on "ArtistSignInAttempt" were added.
--
-- On a database where this has not run, the studio is closed (its sign-in page says so and
-- admin names this migration) and the rest of the site is unchanged.

-- CreateTable: who may sign in to the studio. One row per invited artist.
CREATE TABLE "ArtistStudioAccess" (
    "creatorId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "locale" TEXT NOT NULL DEFAULT 'en',
    "invitedBy" TEXT,
    "invitedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "invitationsSent" INTEGER NOT NULL DEFAULT 0,
    "suspendedAt" TIMESTAMP(3),
    "lastSignInAt" TIMESTAMP(3),
    "signInLockedUntil" TIMESTAMP(3),
    "signInLockedAt" TIMESTAMP(3),
    "signInLockClearedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArtistStudioAccess_pkey" PRIMARY KEY ("creatorId"),
    CONSTRAINT "ArtistStudioAccess_status_check" CHECK ("status" IN ('ACTIVE', 'SUSPENDED')),
    CONSTRAINT "ArtistStudioAccess_locale_check" CHECK ("locale" IN ('en', 'vi')),
    CONSTRAINT "ArtistStudioAccess_email_check" CHECK ("email" = lower("email") AND length("email") BETWEEN 3 AND 254)
);

-- CreateTable: one-time sign-in codes. Only a keyed hash of a code is ever stored.
CREATE TABLE "ArtistSignInCode" (
    "id" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "failedTries" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "invalidatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArtistSignInCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable: every request for a code and every try of one, for the caps. Holds keyed
-- hashes only: never an email address, a network address or a code.
CREATE TABLE "ArtistSignInAttempt" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "emailHash" TEXT NOT NULL,
    "clientHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArtistSignInAttempt_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ArtistSignInAttempt_kind_check" CHECK ("kind" IN ('REQUEST', 'VERIFY'))
);

-- CreateTable: studio sessions. The cookie holds a random token; only its keyed hash is here.
CREATE TABLE "ArtistSession" (
    "id" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArtistSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable: a change an artist proposed to their own profile. Nothing in it is public
-- until the administrator approves it. At most one waiting change set per artist.
CREATE TABLE "ArtistProfileChange" (
    "id" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "proposed" JSONB,
    "pictureObjectKey" TEXT,
    "declineNote" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArtistProfileChange_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ArtistProfileChange_status_check" CHECK ("status" IN ('PENDING', 'APPROVED', 'DECLINED', 'WITHDRAWN'))
);

-- CreateTable: the agreement an artist accepted in the studio: which wording, when, in which session.
CREATE TABLE "ArtistAgreementAcceptance" (
    "id" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "sentences" JSONB NOT NULL DEFAULT '[]',
    "sessionId" TEXT,
    "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArtistAgreementAcceptance_pkey" PRIMARY KEY ("id")
);

-- CreateTable: that the administrator took an artist's hand-made confirmation back, by whom
-- and when. While a row stands, the artist accepting the agreement in the studio does not
-- restore the confirmation; ticking the box again in admin removes the row.
CREATE TABLE "ArtistConfirmationWithdrawal" (
    "creatorId" TEXT NOT NULL,
    "withdrawnBy" TEXT,
    "withdrawnAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArtistConfirmationWithdrawal_pkey" PRIMARY KEY ("creatorId")
);

-- CreateIndex
CREATE UNIQUE INDEX "ArtistStudioAccess_email_key" ON "ArtistStudioAccess"("email");

-- CreateIndex
CREATE INDEX "ArtistSignInCode_creatorId_createdAt_idx" ON "ArtistSignInCode"("creatorId", "createdAt");

-- CreateIndex
CREATE INDEX "ArtistSignInAttempt_kind_emailHash_createdAt_idx" ON "ArtistSignInAttempt"("kind", "emailHash", "createdAt");

-- CreateIndex
CREATE INDEX "ArtistSignInAttempt_kind_clientHash_createdAt_idx" ON "ArtistSignInAttempt"("kind", "clientHash", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ArtistSession_tokenHash_key" ON "ArtistSession"("tokenHash");

-- CreateIndex
CREATE INDEX "ArtistSession_creatorId_idx" ON "ArtistSession"("creatorId");

-- CreateIndex: the housekeeping that deletes old rows looks them up by date.
CREATE INDEX "ArtistSignInAttempt_createdAt_idx" ON "ArtistSignInAttempt"("createdAt");

-- CreateIndex
CREATE INDEX "ArtistProfileChange_status_createdAt_idx" ON "ArtistProfileChange"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ArtistProfileChange_creatorId_idx" ON "ArtistProfileChange"("creatorId");

-- One waiting change set per artist (a partial unique index; Prisma's schema cannot say it).
CREATE UNIQUE INDEX "ArtistProfileChange_one_pending_per_artist" ON "ArtistProfileChange"("creatorId") WHERE "status" = 'PENDING';

-- CreateIndex
CREATE INDEX "ArtistAgreementAcceptance_creatorId_acceptedAt_idx" ON "ArtistAgreementAcceptance"("creatorId", "acceptedAt");

-- AddForeignKey
ALTER TABLE "ArtistStudioAccess" ADD CONSTRAINT "ArtistStudioAccess_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArtistSignInCode" ADD CONSTRAINT "ArtistSignInCode_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArtistSession" ADD CONSTRAINT "ArtistSession_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArtistProfileChange" ADD CONSTRAINT "ArtistProfileChange_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArtistAgreementAcceptance" ADD CONSTRAINT "ArtistAgreementAcceptance_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArtistConfirmationWithdrawal" ADD CONSTRAINT "ArtistConfirmationWithdrawal_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
