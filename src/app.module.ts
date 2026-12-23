import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ActivityModule } from './activity/activity.module';
import { AppController } from './app.controller';
import { AuthModule } from './auth/auth.module';
import { CompaniesModule } from './companies/companies.module';
import { CompanyPackagesModule } from './company-packages/company-packages.module';
import { DriversModule } from './drivers/drivers.module';
import configuration from './config/configuration';
import { validationSchema } from './config/validation.schema';
import { MailModule } from './mail/mail.module';
import { PackagesModule } from './packages/packages.module';
import { PrismaModule } from './prisma/prisma.module';
import { UsersModule } from './users/users.module';
import { VehiclesModule } from './vehicles/vehicles.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validationSchema,
      envFilePath: '.env',
    }),
    PrismaModule,
    MailModule,
    ActivityModule,
    AuthModule,
    PackagesModule,
    CompanyPackagesModule,
    CompaniesModule,
    DriversModule,
    UsersModule,
    VehiclesModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
