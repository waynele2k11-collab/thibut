-- Online payments switch (security audit of 15 Dec 2026, finding SEC-M4): Off, Test or Live,
-- chosen by the admin, and a record of payment messages from Stripe that were not processed
-- because they did not match the switch.
--
-- Additive only: two new tables. No existing table is altered and no row is changed. On a
-- database where this has not run, online payments are OFF (checkout refuses before anything
-- is created or sent to Stripe) and the admin page says the migration is needed.

-- CreateTable
CREATE TABLE "PaymentSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "mode" TEXT NOT NULL DEFAULT 'OFF',
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentSettings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PaymentSettings_single_row_check" CHECK ("id" = 1),
    CONSTRAINT "PaymentSettings_mode_check" CHECK ("mode" IN ('OFF', 'TEST', 'LIVE'))
);

-- CreateTable
CREATE TABLE "PaymentWebhookSkip" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "livemode" BOOLEAN NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentWebhookSkip_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PaymentWebhookSkip_eventId_key" ON "PaymentWebhookSkip"("eventId");

-- CreateIndex
CREATE INDEX "PaymentWebhookSkip_createdAt_idx" ON "PaymentWebhookSkip"("createdAt");
