-- Organizations migration B (docs/specs/organizations.md §7 step 4).
-- Owner columns become required and payouts/quotes become unique per
-- organization. Run only after prisma/backfill-organizations.ts has finished
-- on this database (release card: migrations A, backfill, then this).

-- Guard: stop with a clear message instead of a bare NOT NULL error.
DO $$
DECLARE
  missing text;
  dupes integer;
BEGIN
  SELECT string_agg(t, ', ') INTO missing FROM (
    SELECT 'Product' AS t WHERE EXISTS (SELECT 1 FROM "Product" WHERE "organizationId" IS NULL)
    UNION ALL SELECT 'Order' WHERE EXISTS (SELECT 1 FROM "Order" WHERE "buyerOrgId" IS NULL)
    UNION ALL SELECT 'OrderItem' WHERE EXISTS (SELECT 1 FROM "OrderItem" WHERE "supplierOrgId" IS NULL)
    UNION ALL SELECT 'SupplierPayout' WHERE EXISTS (SELECT 1 FROM "SupplierPayout" WHERE "supplierOrgId" IS NULL)
    UNION ALL SELECT 'Request' WHERE EXISTS (SELECT 1 FROM "Request" WHERE "buyerOrgId" IS NULL)
    UNION ALL SELECT 'Quote' WHERE EXISTS (SELECT 1 FROM "Quote" WHERE "supplierOrgId" IS NULL)
  ) s;
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'Organizations migration B: rows without an owner organization in %. Run prisma/backfill-organizations.ts first.', missing;
  END IF;

  -- Two members of one company paid on the same order would collide on the new
  -- unique key. Payouts are money records, so they are merged by hand, not here.
  SELECT count(*) INTO dupes FROM (
    SELECT 1 FROM "SupplierPayout" GROUP BY "orderId", "supplierOrgId" HAVING count(*) > 1
  ) d;
  IF dupes > 0 THEN
    RAISE EXCEPTION 'Organizations migration B: % order(s) have more than one payout for the same organization. Merge them first (see docs/runbooks/organizations-migration-b.md).', dupes;
  END IF;
END $$;

-- DropIndex
DROP INDEX "SupplierPayout_orderId_supplierId_key";

-- DropIndex
DROP INDEX "Quote_requestId_supplierId_key";

-- AlterTable
ALTER TABLE "Product" ALTER COLUMN "organizationId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Order" ALTER COLUMN "buyerOrgId" SET NOT NULL;

-- AlterTable
ALTER TABLE "OrderItem" ALTER COLUMN "supplierOrgId" SET NOT NULL;

-- AlterTable
ALTER TABLE "SupplierPayout" ALTER COLUMN "supplierOrgId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Request" ALTER COLUMN "buyerOrgId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Quote" ALTER COLUMN "supplierOrgId" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "SupplierPayout_orderId_supplierOrgId_key" ON "SupplierPayout"("orderId", "supplierOrgId");
