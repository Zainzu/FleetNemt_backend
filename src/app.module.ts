import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ActivityModule } from './activity/activity.module';
import { AppController } from './app.controller';
import { AuthModule } from './auth/auth.module';
import { ChangesModule } from './changes/changes.module';
import { CompaniesModule } from './companies/companies.module';
import { CompanyPackagesModule } from './company-packages/company-packages.module';
import { DriverProfileModule } from './driver-profile/driver-profile.module';
import { DriverLeavesModule } from './driver-leaves/driver-leaves.module';
import { DriversModule } from './drivers/drivers.module';
import { InspectionsModule } from './inspections/inspections.module';
import configuration from './config/configuration';
import { validationSchema } from './config/validation.schema';
import { MailModule } from './mail/mail.module';
import { PackagesModule } from './packages/packages.module';
import { PrismaModule } from './prisma/prisma.module';
import { ShiftsModule } from './shifts/shifts.module';
import { StorageModule } from './storage/storage.module';
import { TripsModule } from './trips/trips.module';
import { UsersModule } from './users/users.module';
import { VehicleIssuesModule } from './vehicle-issues/vehicle-issues.module';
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
    StorageModule,
    ActivityModule,
    ChangesModule,
    AuthModule,
    PackagesModule,
    CompanyPackagesModule,
    CompaniesModule,
    DriversModule,
    UsersModule,
    VehiclesModule,
    DriverProfileModule,
    InspectionsModule,
    ShiftsModule,
    DriverLeavesModule,
    VehicleIssuesModule,
    TripsModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
