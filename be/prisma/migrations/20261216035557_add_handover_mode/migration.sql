-- CreateEnum
CREATE TYPE "HandoverMode" AS ENUM ('SELF', 'STAFF');

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "handoverMode" "HandoverMode",
ADD COLUMN     "handoverReason" TEXT,
ADD COLUMN     "handoverSubmittedAt" TIMESTAMP(3),
ADD COLUMN     "requireStaffOverride" BOOLEAN NOT NULL DEFAULT false;
