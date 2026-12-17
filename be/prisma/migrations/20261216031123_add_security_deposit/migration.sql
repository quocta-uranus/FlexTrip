-- CreateEnum
CREATE TYPE "SecurityDepositStatus" AS ENUM ('NONE', 'HELD', 'RELEASED', 'PARTIALLY_DEDUCTED', 'FORFEITED');

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "claimDeadlineAt" TIMESTAMP(3),
ADD COLUMN     "securityDeposit" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "securityDepositDeducted" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "securityDepositStatus" "SecurityDepositStatus" NOT NULL DEFAULT 'NONE';

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "securityDepositPaid" DECIMAL(12,2) NOT NULL DEFAULT 0;
