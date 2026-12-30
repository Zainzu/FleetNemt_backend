import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { CurrentUser } from './decorators/current-user.decorator';
import { Public } from './decorators/public.decorator';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { PasswordService } from './password.service';
import type { AuthUser } from './types/auth-user';

/** For every role, drivers included. */
@ApiTags('Auth - Password')
@UseGuards(ThrottlerGuard)
@Controller('auth')
export class PasswordController {
  constructor(private readonly passwords: PasswordService) {}

  /** Emails a reset link. The reply is the same whether or not the account exists. */
  @Public()
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(
    "If an account uses this email, we've sent a link to reset its password",
  )
  forgot(@Body() dto: ForgotPasswordDto) {
    this.passwords.requestReset(dto.email);
  }

  /** Driver app, step 1: emails a 6-digit code. As above, the reply never says if the account exists. */
  @Public()
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @Post('mobile/forgot-password')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage(
    "If an account uses this email, we've sent a code to reset its password",
  )
  forgotOnMobile(@Body() dto: ForgotPasswordDto) {
    this.passwords.requestResetCode(dto.email);
  }

  /** Driver app, step 2: swaps the code for a token. Step 3 is reset-password, with that token. */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('mobile/verify-reset-code')
  @HttpCode(HttpStatus.OK)
  verifyResetCode(@Body() dto: VerifyEmailDto) {
    return this.passwords.verifyResetCode(dto);
  }

  /** Returns the role, so the page can send drivers to their app. Doesn't log anyone in. */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Password reset')
  reset(@Body() dto: ResetPasswordDto) {
    return this.passwords.reset(dto);
  }

  @ApiBearerAuth()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Password changed')
  async change(@CurrentUser() user: AuthUser, @Body() dto: ChangePasswordDto) {
    await this.passwords.change(user, dto);
  }
}
