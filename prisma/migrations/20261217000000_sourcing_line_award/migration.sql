-- AlterTable
ALTER TABLE "Quote" ADD COLUMN     "allowPartial" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "revisionRequestedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "QuoteLine" ADD COLUMN     "awarded" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "countryOfOrigin" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "leadTimeDays" INTEGER;

-- AlterTable
ALTER TABLE "RequestItem" ADD COLUMN     "awardedQuoteLineId" TEXT;

-- CreateTable
CREATE TABLE "QuoteRevision" (
    "id" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "snapshot" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuoteRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuoteMessage" (
    "id" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "fromUserId" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuoteMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "QuoteRevision_quoteId_revision_key" ON "QuoteRevision"("quoteId", "revision");

-- CreateIndex
CREATE INDEX "QuoteMessage_quoteId_createdAt_idx" ON "QuoteMessage"("quoteId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RequestItem_awardedQuoteLineId_key" ON "RequestItem"("awardedQuoteLineId");

-- AddForeignKey
ALTER TABLE "RequestItem" ADD CONSTRAINT "RequestItem_awardedQuoteLineId_fkey" FOREIGN KEY ("awardedQuoteLineId") REFERENCES "QuoteLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuoteRevision" ADD CONSTRAINT "QuoteRevision_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuoteMessage" ADD CONSTRAINT "QuoteMessage_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuoteMessage" ADD CONSTRAINT "QuoteMessage_fromUserId_fkey" FOREIGN KEY ("fromUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Backfill: requests awarded before line-level awards mark their lines.
UPDATE "QuoteLine" SET "awarded" = true
WHERE "quoteId" IN (SELECT "id" FROM "Quote" WHERE "status" = 'ACCEPTED');

UPDATE "RequestItem" ri SET "awardedQuoteLineId" = ql."id"
FROM "QuoteLine" ql JOIN "Quote" q ON q."id" = ql."quoteId"
WHERE q."status" = 'ACCEPTED' AND ql."requestItemId" = ri."id";
