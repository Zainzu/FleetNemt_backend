import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CompanyPackagesModule } from '../company-packages/company-packages.module';
import { CompaniesController } from './companies.controller';
import { CompaniesService } from './companies.service';

@Module({
  imports: [AuthModule, CompanyPackagesModule],
  controllers: [CompaniesController],
  providers: [CompaniesService],
})
export class CompaniesModule {}
