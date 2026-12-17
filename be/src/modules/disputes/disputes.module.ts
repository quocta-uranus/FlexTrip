import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { AuthModule } from '../auth/auth.module';
import { DisputesController } from './disputes.controller';
import { DisputesService } from './disputes.service';
import { DisputeSlaService, DISPUTE_QUEUE } from './dispute-sla.service';
import { DisputeProcessor } from './dispute.processor';

@Module({
  imports: [AuthModule, BullModule.registerQueue({ name: DISPUTE_QUEUE })],
  controllers: [DisputesController],
  providers: [DisputesService, DisputeSlaService, DisputeProcessor],
  exports: [DisputesService, DisputeSlaService],
})
export class DisputesModule {}
