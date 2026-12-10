-- AlterTable
ALTER TABLE "SupplierProfile" ADD COLUMN     "brands" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "certifications" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "companyType" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "employees" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "linkedinUrl" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "markets" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "yearFounded" INTEGER,
ADD COLUMN     "youtubeUrl" TEXT NOT NULL DEFAULT '';

