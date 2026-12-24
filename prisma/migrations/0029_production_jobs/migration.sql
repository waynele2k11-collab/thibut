-- Wave 5 (TB-M06): Fulfillment Adapter tables — ProductionMaker, ProductionJob, ProductionJobEvent.
-- Strictly additive: zero ALTER/DROP on existing tables; safe if code deploys ahead of migration.
-- Enforces founder Dec 22, 2026 decisions: local makers & POD adapters, shipping route per job
-- (VIA_THIBUT default, DIRECT_FROM_MAKER after first completed order), and immutable audit trail.

CREATE TABLE "ProductionMaker" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "adapterKind" TEXT NOT NULL DEFAULT 'LOCAL_SUBCONTRACT',
    "defaultShippingRoute" TEXT NOT NULL DEFAULT 'VIA_THIBUT',
    "completedJobsCount" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductionMaker_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ProductionMaker_code_key" UNIQUE ("code"),
    CONSTRAINT "ProductionMaker_adapterKind_check" CHECK ("adapterKind" IN ('LOCAL_SUBCONTRACT', 'POD')),
    CONSTRAINT "ProductionMaker_defaultShippingRoute_check" CHECK ("defaultShippingRoute" IN ('VIA_THIBUT', 'DIRECT_FROM_MAKER')),
    CONSTRAINT "ProductionMaker_completedJobsCount_check" CHECK ("completedJobsCount" >= 0)
);

CREATE INDEX "ProductionMaker_active_adapterKind_idx" ON "ProductionMaker"("active", "adapterKind");

CREATE TABLE "ProductionJob" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderItemId" TEXT,
    "designRequestId" TEXT,
    "makerId" TEXT NOT NULL,
    "adapterKind" TEXT NOT NULL,
    "shippingRoute" TEXT NOT NULL DEFAULT 'VIA_THIBUT',
    "vendorReference" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "approvedFileSha256" TEXT,
    "packetSummaryJson" JSONB,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "trackingCarrier" TEXT,
    "trackingNumber" TEXT,
    "qcNotes" TEXT,
    "dispatchedBy" TEXT,
    "dispatchedAt" TIMESTAMP(3),
    "shippedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductionJob_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ProductionJob_idempotencyKey_key" UNIQUE ("idempotencyKey"),
    CONSTRAINT "ProductionJob_vendorReference_key" UNIQUE ("vendorReference"),
    CONSTRAINT "ProductionJob_adapterKind_check" CHECK ("adapterKind" IN ('LOCAL_SUBCONTRACT', 'POD')),
    CONSTRAINT "ProductionJob_shippingRoute_check" CHECK ("shippingRoute" IN ('VIA_THIBUT', 'DIRECT_FROM_MAKER')),
    CONSTRAINT "ProductionJob_status_check" CHECK ("status" IN (
        'PENDING',
        'ROUTED',
        'ACCEPTED',
        'MANUFACTURING',
        'QC_PASSED',
        'QC_FAILED',
        'SHIPPED',
        'DELIVERED',
        'EXCEPTION',
        'CANCELLED'
    )),
    CONSTRAINT "ProductionJob_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ProductionJob_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ProductionJob_designRequestId_fkey" FOREIGN KEY ("designRequestId") REFERENCES "DesignRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ProductionJob_makerId_fkey" FOREIGN KEY ("makerId") REFERENCES "ProductionMaker"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "ProductionJob_orderId_status_idx" ON "ProductionJob"("orderId", "status");
CREATE INDEX "ProductionJob_makerId_status_idx" ON "ProductionJob"("makerId", "status");
CREATE INDEX "ProductionJob_status_createdAt_idx" ON "ProductionJob"("status", "createdAt");

-- Enforce at most one active (non-CANCELLED, non-QC_FAILED) ProductionJob per catalog item or custom order (audit W5-C3).
CREATE UNIQUE INDEX "ProductionJob_active_item_uidx"
    ON "ProductionJob"("orderId", "orderItemId")
    WHERE "orderItemId" IS NOT NULL AND "status" NOT IN ('CANCELLED', 'QC_FAILED');

CREATE UNIQUE INDEX "ProductionJob_active_custom_uidx"
    ON "ProductionJob"("orderId")
    WHERE "orderItemId" IS NULL AND "status" NOT IN ('CANCELLED', 'QC_FAILED');

CREATE TABLE "ProductionJobEvent" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductionJobEvent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ProductionJobEvent_actor_check" CHECK ("actor" IN ('ADMIN', 'WEBHOOK', 'SYSTEM')),
    CONSTRAINT "ProductionJobEvent_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ProductionJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "ProductionJobEvent_jobId_createdAt_idx" ON "ProductionJobEvent"("jobId", "createdAt");
