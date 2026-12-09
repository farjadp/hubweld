-- Order source, fee fields fixed at creation, supplier payout ledger, rate limits.
-- See docs/specs/commission.md. Additive only; existing orders get no payout rows.

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "buyerConfirmedAt" TIMESTAMP(3),
ADD COLUMN     "buyerPremiumBps" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "buyerPremiumCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "commissionBps" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "commissionCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'CART',
ADD COLUMN     "sourceId" TEXT;

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "fulfilledAt" TIMESTAMP(3),
ALTER COLUMN "productId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "SupplierPayout" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "goodsCents" INTEGER NOT NULL,
    "freightCents" INTEGER NOT NULL DEFAULT 0,
    "grossCents" INTEGER NOT NULL,
    "commissionCents" INTEGER NOT NULL DEFAULT 0,
    "netCents" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ON_HOLD',
    "dueAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "method" TEXT NOT NULL DEFAULT '',
    "reference" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "recordedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierPayout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RateLimit" (
    "key" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "RateLimit_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "SupplierPayout_status_dueAt_idx" ON "SupplierPayout"("status", "dueAt");

-- CreateIndex
CREATE INDEX "SupplierPayout_supplierId_idx" ON "SupplierPayout"("supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierPayout_orderId_supplierId_key" ON "SupplierPayout"("orderId", "supplierId");

-- CreateIndex
CREATE INDEX "Order_source_sourceId_idx" ON "Order"("source", "sourceId");

-- AddForeignKey
ALTER TABLE "SupplierPayout" ADD CONSTRAINT "SupplierPayout_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPayout" ADD CONSTRAINT "SupplierPayout_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPayout" ADD CONSTRAINT "SupplierPayout_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

