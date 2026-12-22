import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { AuthModule } from '../auth/auth.module';
import { PaymentsModule } from '../payments/payments.module';
import { DisputesController } from './disputes.controller';
import { DisputesService } from './disputes.service';
import { DisputeSlaService, DISPUTE_QUEUE } from './dispute-sla.service';
import { DisputeProcessor } from './dispute.processor';
import { DisputeSettlementService } from './dispute-settlement.service';

@Module({
  imports: [AuthModule, PaymentsModule, BullModule.registerQueue({ name: DISPUTE_QUEUE })],
  controllers: [DisputesController],
  providers: [DisputesService, DisputeSettlementService, DisputeSlaService, DisputeProcessor],
  exports: [DisputesService, DisputeSlaService],
})
export class DisputesModule {}
