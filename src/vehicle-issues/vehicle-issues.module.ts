import { Module } from '@nestjs/common';
import { CompanyPackagesModule } from '../company-packages/company-packages.module';
import { VehicleIssuesController } from './vehicle-issues.controller';
import { VehicleIssuesService } from './vehicle-issues.service';

@Module({
  imports: [CompanyPackagesModule], // ActivePackageGuard's service
  controllers: [VehicleIssuesController],
  providers: [VehicleIssuesService],
})
export class VehicleIssuesModule {}
