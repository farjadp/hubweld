-- Multi-currency (docs/specs/multi-currency.md). Additive. Every existing row is CAD at rate 1,
-- and the CAD ledger columns are backfilled so history reads exactly as before.

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'CAD';

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "commissionCadCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'CAD',
ADD COLUMN     "fxRateMicros" INTEGER NOT NULL DEFAULT 1000000,
ADD COLUMN     "fxSpreadBps" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "totalCadCents" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "listCurrency" TEXT NOT NULL DEFAULT 'CAD',
ADD COLUMN     "listFxRateMicros" INTEGER NOT NULL DEFAULT 1000000,
ADD COLUMN     "listPriceCents" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "cadCreditedCents" INTEGER,
ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'CAD';

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'CAD';

-- AlterTable
ALTER TABLE "Quote" ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'CAD';

-- AlterTable
ALTER TABLE "SupplierPayout" ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'CAD',
ADD COLUMN     "fxRateMicros" INTEGER NOT NULL DEFAULT 1000000;

-- CreateTable
CREATE TABLE "FxRate" (
    "id" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "rateMicros" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "asOf" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FxRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppSetting" (
    "key" TEXT NOT NULL,
    "valueJson" TEXT NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppSetting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "AppSettingChange" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "beforeJson" TEXT NOT NULL,
    "afterJson" TEXT NOT NULL,
    "changedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AppSettingChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FxRate_currency_asOf_key" ON "FxRate"("currency", "asOf");

-- CreateIndex
CREATE INDEX "AppSettingChange_key_createdAt_idx" ON "AppSettingChange"("key", "createdAt");


-- Backfill: existing amounts are CAD.
UPDATE "Order" SET "totalCadCents" = "totalCents", "commissionCadCents" = "commissionCents";
UPDATE "OrderItem" SET "listPriceCents" = "priceCents";
UPDATE "Payment" SET "cadCreditedCents" = "amountCents";
