import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { Public } from './decorators/public.decorator';
import { ReqMeta } from './decorators/req-meta.decorator';
import { RegisterDto } from './dto/register.dto';
import { ResendVerificationDto } from './dto/resend-verification.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { RefreshCookieService } from './refresh-cookie.service';
import { RegistrationService } from './registration.service';
import type { RequestMeta } from './types/request-meta';

@ApiTags('Auth - Registration')
@Public()
@UseGuards(ThrottlerGuard)
@Controller('auth')
export class RegistrationController {
  constructor(
    private readonly registration: RegistrationService,
    private readonly cookie: RefreshCookieService,
  ) {}

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('register')
  @ResponseMessage('Verification code sent to your email')
  register(@Body() dto: RegisterDto) {
    return this.registration.register(dto);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Email verified')
  async verifyEmail(
    @Body() dto: VerifyEmailDto,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { tokens, user } = await this.registration.verifyEmail(dto, meta);
    this.cookie.set(res, tokens.refreshToken, tokens.refreshTokenExpiresAt);
    return {
      accessToken: tokens.accessToken,
      expiresIn: tokens.expiresIn,
      user,
    };
  }

  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('A new verification code has been sent to your email')
  async resend(@Body() dto: ResendVerificationDto) {
    await this.registration.resendCode(dto.email);
  }
}
