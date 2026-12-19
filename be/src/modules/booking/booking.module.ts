import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { BookingController } from './booking.controller';
import { BookingService } from './booking.service';
import { BookingProcessor } from './booking.processor';
import { AuthModule } from '../auth/auth.module';
import { AvailabilityModule } from '../availability/availability.module';
import { ContractsModule } from '../contracts/contracts.module';
import { PaymentsModule } from '../payments/payments.module';
import { VouchersModule } from '../vouchers/vouchers.module';
import { BOOKING_QUEUE } from './booking.constants';
import { OverdueService } from './overdue.service';
import { DisruptionService } from './disruption.service';

@Module({
  imports: [
    AuthModule,
    AvailabilityModule,
    ContractsModule,
    PaymentsModule,
    VouchersModule,
    BullModule.registerQueue({ name: BOOKING_QUEUE }),
  ],
  controllers: [BookingController],
  providers: [BookingService, BookingProcessor, OverdueService, DisruptionService],
  exports: [BookingService, OverdueService, DisruptionService],
})
export class BookingModule {}
