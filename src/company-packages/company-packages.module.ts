import { Module } from '@nestjs/common';
import { CompanyPackagesController } from './company-packages.controller';
import { CompanyPackagesService } from './company-packages.service';

@Module({
  controllers: [CompanyPackagesController],
  providers: [CompanyPackagesService],
  exports: [CompanyPackagesService], // used by AuthModule (/auth/me) and by ActivePackageGuard users
})
export class CompanyPackagesModule {}
