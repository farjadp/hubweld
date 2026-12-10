# Organizations migration B — owner columns required, payouts per organization

Migration `20261211000000_org_owner_required` (branch `feat/organizations-b`).
Spec: `docs/specs/organizations.md` §7 step 4.

## What it changes

- `Product.organizationId`, `Order.buyerOrgId`, `OrderItem.supplierOrgId`,
  `SupplierPayout.supplierOrgId`, `Request.buyerOrgId` and `Quote.supplierOrgId`
  become `NOT NULL`.
- Payouts become one row per supplier **organization** per order
  (`SupplierPayout_orderId_supplierOrgId_key`), replacing one row per supplier
  user. Two members of one company selling on the same order are now paid as
  one company.
- Quotes keep only the per-organization unique key (`requestId, supplierOrgId`).

## Order of the release — this is its own deploy

The container runs `prisma migrate deploy` on boot, so migration B must not
ship in the same deploy as phases 1 and 2.

1. Deploy phases 1 + 2 (`feat/organizations`, `feat/organizations-2`) — migration A.
2. Back up the database.
3. Run the backfill from **that** release:
   `DATABASE_URL=... npx tsx prisma/backfill-organizations.ts` (it is removed
   in this branch because nothing can be left without an owner after B).
   It must exit 0.
4. Run the pre-flight queries below. Both must return no rows.
5. Deploy `feat/organizations-b`.

## Pre-flight (read-only)

```sql
-- Rows with no owner organization: must be empty.
SELECT 'Product' t, count(*) FROM "Product" WHERE "organizationId" IS NULL
UNION ALL SELECT 'Order', count(*) FROM "Order" WHERE "buyerOrgId" IS NULL
UNION ALL SELECT 'OrderItem', count(*) FROM "OrderItem" WHERE "supplierOrgId" IS NULL
UNION ALL SELECT 'SupplierPayout', count(*) FROM "SupplierPayout" WHERE "supplierOrgId" IS NULL
UNION ALL SELECT 'Request', count(*) FROM "Request" WHERE "buyerOrgId" IS NULL
UNION ALL SELECT 'Quote', count(*) FROM "Quote" WHERE "supplierOrgId" IS NULL;

-- Orders with two payouts for one organization: must be empty.
SELECT "orderId", "supplierOrgId", count(*), array_agg(id || ':' || status)
FROM "SupplierPayout" GROUP BY "orderId", "supplierOrgId" HAVING count(*) > 1;
```

Two payouts for one organization can only exist when two members of the same
company sold on one order between steps 1 and 5. Merge each pair by hand before
deploying: keep one row, add the other's `goodsCents`, `freightCents`,
`grossCents`, `commissionCents` and `netCents` to it, delete the other. If one
of the pair is already `PAID`, do not merge — talk to Farjad first.

## If the deploy stops at the migration

The migration starts with a guard that raises before changing anything when
step 3 or 4 was skipped. The container then fails to boot (the old deploy keeps
serving) and Prisma records the migration as failed. To recover:

1. Fix the data (steps 3–4).
2. `DATABASE_URL=... npx prisma migrate resolve --rolled-back 20261211000000_org_owner_required`
3. Redeploy.

## Rollback

Reversible while no payout has been created under the new key:

```sql
DROP INDEX "SupplierPayout_orderId_supplierOrgId_key";
CREATE UNIQUE INDEX "SupplierPayout_orderId_supplierId_key" ON "SupplierPayout"("orderId", "supplierId");
CREATE UNIQUE INDEX "Quote_requestId_supplierId_key" ON "Quote"("requestId", "supplierId");
ALTER TABLE "Product" ALTER COLUMN "organizationId" DROP NOT NULL;
-- …same DROP NOT NULL for the other five columns.
```

Then deploy the previous release and mark the migration rolled back. Restoring
the per-user unique key fails if a company already has one merged payout that
covers two members; the backup from step 2 is the fallback.
