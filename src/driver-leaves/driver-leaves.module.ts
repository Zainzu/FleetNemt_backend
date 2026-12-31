import { Module } from '@nestjs/common';
import { CompanyPackagesModule } from '../company-packages/company-packages.module';
import { DriverLeavesController } from './driver-leaves.controller';
import { DriverLeavesService } from './driver-leaves.service';

@Module({
  imports: [CompanyPackagesModule], // ActivePackageGuard's service
  controllers: [DriverLeavesController],
  providers: [DriverLeavesService],
})
export class DriverLeavesModule {}
