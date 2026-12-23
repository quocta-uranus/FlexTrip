-- AlterTable
ALTER TABLE "StaffProfile" ADD COLUMN     "specialties" TEXT[] DEFAULT ARRAY[]::TEXT[];
