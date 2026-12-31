import { Module } from '@nestjs/common';
import { CompanyPackagesModule } from '../company-packages/company-packages.module';
import { InspectionReportsController } from './inspection-reports.controller';
import { InspectionReportsService } from './inspection-reports.service';
import { InspectionsController } from './inspections.controller';
import { InspectionsService } from './inspections.service';

@Module({
  imports: [CompanyPackagesModule], // ActivePackageGuard's service
  controllers: [InspectionsController, InspectionReportsController],
  providers: [InspectionsService, InspectionReportsService],
})
export class InspectionsModule {}
