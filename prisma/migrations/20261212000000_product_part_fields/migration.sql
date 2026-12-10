-- Part-level catalogue fields (docs/specs/catalogue-parts.md §2). Additive.
-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "altPartKeys" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "altPartNumbers" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "condition" TEXT NOT NULL DEFAULT 'NEW',
ADD COLUMN     "countryOfOrigin" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "datasheetUrl" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "gtin" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "leadTimeDays" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "partKey" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "partNumber" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "warrantyMonths" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "weightGrams" INTEGER;

-- CreateIndex
CREATE INDEX "Product_partKey_idx" ON "Product"("partKey");

-- CreateIndex
CREATE INDEX "Product_organizationId_sku_idx" ON "Product"("organizationId", "sku");

