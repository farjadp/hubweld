-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "billAddress" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "billCountry" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "billName" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "billTaxNumber" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "OrgAddress" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "name" TEXT NOT NULL,
    "company" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "region" TEXT NOT NULL DEFAULT '',
    "postal" TEXT NOT NULL DEFAULT '',
    "country" TEXT NOT NULL DEFAULT 'CA',
    "phone" TEXT NOT NULL DEFAULT '',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isBilling" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrgAddress_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrgAddress_organizationId_idx" ON "OrgAddress"("organizationId");

-- AddForeignKey
ALTER TABLE "OrgAddress" ADD CONSTRAINT "OrgAddress_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

