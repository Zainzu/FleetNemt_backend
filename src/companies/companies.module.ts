import { Module } from '@nestjs/common';
import { CompanyPackagesModule } from '../company-packages/company-packages.module';
import { CompaniesController } from './companies.controller';
import { CompaniesService } from './companies.service';

@Module({
  imports: [CompanyPackagesModule],
  controllers: [CompaniesController],
  providers: [CompaniesService],
})
export class CompaniesModule {}
