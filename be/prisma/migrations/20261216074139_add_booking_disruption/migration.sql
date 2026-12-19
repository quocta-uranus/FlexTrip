-- CreateEnum
CREATE TYPE "DisruptionStatus" AS ENUM ('NONE', 'AFFECTED', 'SWAPPED', 'REFUNDED', 'VOUCHERED');

-- AlterEnum
ALTER TYPE "VoucherSource" ADD VALUE 'COMPENSATION';

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "disruptedByBookingId" TEXT,
ADD COLUMN     "disruptionDeadlineAt" TIMESTAMP(3),
ADD COLUMN     "disruptionStatus" "DisruptionStatus" NOT NULL DEFAULT 'NONE';
