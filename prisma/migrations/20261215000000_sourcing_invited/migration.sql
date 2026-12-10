-- Sourcing v2.1 (docs/specs/sourcing-v2.md): invited requests, entry points, RQ numbers. Additive.

-- AlterTable
ALTER TABLE "Request" ADD COLUMN     "number" TEXT,
ADD COLUMN     "openToAllAfter" TIMESTAMP(3),
ADD COLUMN     "origin" TEXT NOT NULL DEFAULT 'FORM',
ADD COLUMN     "visibility" TEXT NOT NULL DEFAULT 'OPEN';

-- AlterTable
ALTER TABLE "RequestItem" ADD COLUMN     "partKey" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "productId" TEXT;

-- CreateTable
CREATE TABLE "RequestInvite" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "supplierOrgId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'INVITED',
    "declineReason" TEXT NOT NULL DEFAULT '',
    "declineNote" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RequestInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Sequence" (
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Sequence_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "RequestInvite_supplierOrgId_status_idx" ON "RequestInvite"("supplierOrgId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "RequestInvite_requestId_supplierOrgId_key" ON "RequestInvite"("requestId", "supplierOrgId");

-- CreateIndex
CREATE UNIQUE INDEX "Request_number_key" ON "Request"("number");

-- CreateIndex
CREATE INDEX "RequestItem_partKey_idx" ON "RequestItem"("partKey");

-- AddForeignKey
ALTER TABLE "RequestItem" ADD CONSTRAINT "RequestItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestInvite" ADD CONSTRAINT "RequestInvite_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestInvite" ADD CONSTRAINT "RequestInvite_supplierOrgId_fkey" FOREIGN KEY ("supplierOrgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Backfill: number existing requests per year, oldest first, and start each
-- year's counter after them.
WITH n AS (
  SELECT id,
         EXTRACT(YEAR FROM "createdAt")::int AS y,
         ROW_NUMBER() OVER (PARTITION BY EXTRACT(YEAR FROM "createdAt") ORDER BY "createdAt", id) AS rn
  FROM "Request"
)
UPDATE "Request" r SET "number" = 'RQ-' || n.y || '-' || LPAD(n.rn::text, 4, '0') FROM n WHERE r.id = n.id;

INSERT INTO "Sequence" ("key", "value")
SELECT 'RQ-' || EXTRACT(YEAR FROM "createdAt")::int, COUNT(*)::int FROM "Request" GROUP BY EXTRACT(YEAR FROM "createdAt");

-- Part keys for existing lines, as normalisePart() makes them (ASCII letters and digits, upper-case).
UPDATE "RequestItem" SET "partKey" = REGEXP_REPLACE(UPPER("partNumber"), '[^A-Z0-9]', '', 'g') WHERE "partNumber" <> '';
