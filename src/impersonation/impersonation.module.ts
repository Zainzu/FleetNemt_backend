import { Module } from '@nestjs/common';
import { MfaModule } from '../mfa/mfa.module';
import { ImpersonationAuditService } from './impersonation-audit.service';
import { ImpersonationController } from './impersonation.controller';
import { ImpersonationService } from './impersonation.service';

/** ImpersonationGuard is registered in AuthModule, where the order of the guards is set. */
@Module({
  imports: [MfaModule],
  controllers: [ImpersonationController],
  providers: [ImpersonationService, ImpersonationAuditService],
  exports: [ImpersonationService, ImpersonationAuditService],
})
export class ImpersonationModule {}
