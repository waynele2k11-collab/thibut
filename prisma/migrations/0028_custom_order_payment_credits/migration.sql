-- Wave 4b (TB-M05b / W4A-L2): Additive side-table storing the immutable credited deposit snapshot
-- for each settled DesignRequestPayment so later quote revisions can never drift credited totals.
-- Strictly additive: zero ALTER/DROP on existing tables; safe if code deploys ahead of migration.

CREATE TABLE "DesignRequestPaymentCredit" (
    "paymentId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "quoteId" TEXT,
    "creditedMinor" BIGINT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesignRequestPaymentCredit_pkey" PRIMARY KEY ("paymentId"),
    CONSTRAINT "DesignRequestPaymentCredit_creditedMinor_check" CHECK ("creditedMinor" >= 0),
    CONSTRAINT "DesignRequestPaymentCredit_currency_check" CHECK ("currency" = 'USD'),
    CONSTRAINT "DesignRequestPaymentCredit_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "DesignRequestPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "DesignRequestPaymentCredit_requestId_idx" ON "DesignRequestPaymentCredit"("requestId");
