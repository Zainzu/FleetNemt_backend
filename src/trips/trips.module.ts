import { Module } from '@nestjs/common';
import { CompanyPackagesModule } from '../company-packages/company-packages.module';
import { DriverTripsController } from './driver-trips.controller';
import { DriverTripsService } from './driver-trips.service';
import { TripAssignmentsService } from './trip-assignments.service';
import { TripsController } from './trips.controller';
import { TripsService } from './trips.service';

@Module({
  imports: [CompanyPackagesModule], // ActivePackageGuard's service
  controllers: [TripsController, DriverTripsController],
  providers: [TripsService, TripAssignmentsService, DriverTripsService],
})
export class TripsModule {}
