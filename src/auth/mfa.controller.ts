import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { UserRole } from '../generated/prisma/client';
import { CurrentUser } from './decorators/current-user.decorator';
import { Roles } from './decorators/roles.decorator';
import { ConfirmIdentityDto, MfaCodeDto } from './dto/mfa.dto';
import { MfaSettingsService } from './mfa-settings.service';
import type { AuthUser } from './types/auth-user';

/** Super admins only, for their own account. */
@ApiTags('Auth - MFA')
@ApiBearerAuth()
@Roles(UserRole.SUPER_ADMIN)
@UseGuards(ThrottlerGuard)
@Throttle({ default: { limit: 10, ttl: 60_000 } })
@Controller('auth/mfa')
export class MfaController {
  constructor(private readonly settings: MfaSettingsService) {}

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get()
  status(@CurrentUser() user: AuthUser) {
    return this.settings.status(user);
  }

  @Post('phone')
  @HttpCode(HttpStatus.OK)
  beginPhoneChange(
    @CurrentUser() user: AuthUser,
    @Body() dto: ConfirmIdentityDto,
  ) {
    return this.settings.beginPhoneChange(user, dto);
  }

  @Post('phone/confirm')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Authenticator app changed')
  async confirmPhoneChange(
    @CurrentUser() user: AuthUser,
    @Body() { code }: MfaCodeDto,
  ) {
    await this.settings.confirmPhoneChange(user, code);
  }

  @Post('recovery-codes')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('New recovery codes created')
  renewRecoveryCodes(
    @CurrentUser() user: AuthUser,
    @Body() dto: ConfirmIdentityDto,
  ) {
    return this.settings.renewRecoveryCodes(user, dto);
  }
}
