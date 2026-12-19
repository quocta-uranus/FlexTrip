-- AlterTable
ALTER TABLE "Listing" ADD COLUMN     "conditionCommitmentUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "conditionVerifiedBy" TEXT,
ADD COLUMN     "highValueApprovedAt" TIMESTAMP(3),
ADD COLUMN     "highValueApprovedById" TEXT;
