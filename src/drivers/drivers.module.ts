import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CompanyPackagesModule } from '../company-packages/company-packages.module';
import { DriversController } from './drivers.controller';
import { DriversService } from './drivers.service';

@Module({
  imports: [AuthModule, CompanyPackagesModule], // SessionService; ActivePackageGuard's service
  controllers: [DriversController],
  providers: [DriversService],
})
export class DriversModule {}
