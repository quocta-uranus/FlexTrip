import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TripInvitesController, TripsController } from './trips.controller';
import { TripsService } from './trips.service';

@Module({
  imports: [AuthModule],
  controllers: [TripsController, TripInvitesController],
  providers: [TripsService],
})
export class TripsModule {}
