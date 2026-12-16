-- Online payments switch (security audit of 15 Dec 2026, finding SEC-M4; review PS-M1, PS-L3):
-- Off, Test or Live, chosen by the admin, kept once per environment (production, preview,
-- development) so that a save made on one never changes another, even on a shared database;
-- a history of every change; and a record of payment messages from Stripe that were not
-- processed.
--
-- Additive only: three new tables. No existing table is altered and no row is changed. On a
-- database where this has not run, online payments are OFF (checkout refuses before anything
-- is created or sent to Stripe) and the admin page says the migration is needed.
--
-- This file was rewritten once on 15 Dec 2026, before it was given to anyone to apply. A
-- database that somehow holds the first version has "PaymentSettings" with a column "id":
-- see docs/HANDOFF.md for the check and what to do.

-- CreateTable
CREATE TABLE "PaymentSettings" (
    "environment" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'OFF',
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentSettings_pkey" PRIMARY KEY ("environment"),
    CONSTRAINT "PaymentSettings_environment_check" CHECK ("environment" IN ('production', 'preview', 'development')),
    CONSTRAINT "PaymentSettings_mode_check" CHECK ("mode" IN ('OFF', 'TEST', 'LIVE'))
);

-- CreateTable
CREATE TABLE "PaymentSettingsChange" (
    "id" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "fromMode" TEXT NOT NULL,
    "toMode" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentSettingsChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentWebhookSkip" (
    "id" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "livemode" BOOLEAN NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentWebhookSkip_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PaymentSettingsChange_environment_createdAt_idx" ON "PaymentSettingsChange"("environment", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentWebhookSkip_environment_eventId_key" ON "PaymentWebhookSkip"("environment", "eventId");

-- CreateIndex
CREATE INDEX "PaymentWebhookSkip_environment_createdAt_idx" ON "PaymentWebhookSkip"("environment", "createdAt");
