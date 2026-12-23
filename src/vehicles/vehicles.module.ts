import { Module } from '@nestjs/common';
import { CompanyPackagesModule } from '../company-packages/company-packages.module';
import { VehiclesController } from './vehicles.controller';
import { VehiclesService } from './vehicles.service';

@Module({
  imports: [CompanyPackagesModule], // ActivePackageGuard's service
  controllers: [VehiclesController],
  providers: [VehiclesService],
})
export class VehiclesModule {}
