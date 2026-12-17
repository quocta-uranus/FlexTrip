-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "inspectionFee" DECIMAL(10,2) NOT NULL DEFAULT 0,
ADD COLUMN     "staffProcedureOk" BOOLEAN;

-- AlterTable
ALTER TABLE "CommissionLedger" ADD COLUMN     "staffFixedFee" DECIMAL(10,2) NOT NULL DEFAULT 0,
ADD COLUMN     "staffHighValueFee" DECIMAL(10,2) NOT NULL DEFAULT 0,
ADD COLUMN     "staffValueFee" DECIMAL(10,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "inspectionFeePaid" DECIMAL(10,2) NOT NULL DEFAULT 0;
