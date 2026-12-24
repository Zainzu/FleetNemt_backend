import { Module } from '@nestjs/common';
import { MfaService } from './mfa.service';

/** Only the codes themselves. The login and settings that ask for them are in AuthModule. */
@Module({
  providers: [MfaService],
  exports: [MfaService],
})
export class MfaModule {}
