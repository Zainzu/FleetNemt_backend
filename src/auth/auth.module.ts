import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { CompanyPackagesModule } from '../company-packages/company-packages.module';
import { AppConfiguration } from '../config/configuration.interface';
import { ImpersonationGuard } from '../impersonation/guards/impersonation.guard';
import { ImpersonationModule } from '../impersonation/impersonation.module';
import { MfaModule } from '../mfa/mfa.module';
import { AdminLoginService } from './admin-login.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { EmailedLinkService } from './emailed-link.service';
import { InvitationService } from './invitation.service';
import { MfaController } from './mfa.controller';
import { MfaSettingsService } from './mfa-settings.service';
import { PasswordController } from './password.controller';
import { PasswordService } from './password.service';
import { RefreshCookieService } from './refresh-cookie.service';
import { RegistrationController } from './registration.controller';
import { RegistrationService } from './registration.service';
import { EmailVerificationService } from './email-verification.service';
import { SessionService } from './session.service';
import { VerificationCodeService } from './verification-code.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';

@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfiguration, true>) => ({
        secret: config.get('auth.accessSecret', { infer: true }),
        signOptions: {
          expiresIn: config.get('auth.accessTtlSeconds', { infer: true }),
        },
      }),
    }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 60 }]),
    CompanyPackagesModule,
    ImpersonationModule,
    MfaModule,
  ],
  controllers: [
    AuthController,
    RegistrationController,
    PasswordController,
    MfaController,
  ],
  providers: [
    AuthService,
    AdminLoginService,
    MfaSettingsService,
    SessionService,
    RefreshCookieService,
    VerificationCodeService,
    EmailVerificationService,
    RegistrationService,
    EmailedLinkService,
    InvitationService,
    PasswordService,
    // Order matters: authenticate first, then what impersonating allows, then check roles.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: ImpersonationGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [
    SessionService, // DriversModule calls revokeAll() when blocking a driver
    InvitationService,
  ],
})
export class AuthModule {}
