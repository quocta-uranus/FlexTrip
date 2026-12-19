-- CreateEnum
CREATE TYPE "DisputeScenario" AS ENUM ('DAMAGE_MINOR', 'DAMAGE_MAJOR_OR_LOST', 'LATE_RETURN', 'TRAVELER_NO_SHOW', 'PROVIDER_NO_DELIVERY');

-- CreateEnum
CREATE TYPE "DisputeSide" AS ENUM ('TRAVELER', 'PROVIDER', 'STAFF');

-- CreateEnum
CREATE TYPE "ExcessStatus" AS ENUM ('NONE', 'OUTSTANDING', 'PAID', 'WAIVED');

-- AlterTable
ALTER TABLE "Dispute" ADD COLUMN     "deductedFromDeposit" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "excessAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "excessStatus" "ExcessStatus" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "respondByAt" TIMESTAMP(3),
ADD COLUMN     "scenario" "DisputeScenario",
ADD COLUMN     "slaDueAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "DisputeSubmission" (
    "id" TEXT NOT NULL,
    "disputeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "side" "DisputeSide" NOT NULL,
    "statement" TEXT NOT NULL,
    "photoUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "amount" DECIMAL(12,2),
    "agrees" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DisputeSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DisputeSubmission_disputeId_createdAt_idx" ON "DisputeSubmission"("disputeId", "createdAt");

-- AddForeignKey
ALTER TABLE "DisputeSubmission" ADD CONSTRAINT "DisputeSubmission_disputeId_fkey" FOREIGN KEY ("disputeId") REFERENCES "Dispute"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DisputeSubmission" ADD CONSTRAINT "DisputeSubmission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
