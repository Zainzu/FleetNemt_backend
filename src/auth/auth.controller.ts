import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { ResponseMessage } from '../common/decorators/response-message.decorator';
import { ClientType, UserRole } from '../generated/prisma/client';
import { AdminLoginService } from './admin-login.service';
import { AuthService } from './auth.service';
import { CurrentUser } from './decorators/current-user.decorator';
import { Public } from './decorators/public.decorator';
import { Roles } from './decorators/roles.decorator';
import { ReqMeta } from './decorators/req-meta.decorator';
import { LoginDto } from './dto/login.dto';
import { VerifyAdminLoginDto } from './dto/mfa.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { RefreshCookieService } from './refresh-cookie.service';
import type { AuthUser } from './types/auth-user';
import type { IssuedTokens } from './types/issued-tokens';
import type { RequestMeta } from './types/request-meta';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly adminLogins: AdminLoginService,
    private readonly cookie: RefreshCookieService,
  ) {}

  /** Dashboard login: company admins only. */
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } }) // 5 attempts / minute / IP
  @Post('web/login')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Logged in')
  async webLogin(
    @Body() dto: LoginDto,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { tokens, user } = await this.auth.login(dto, 'COMPANY', meta);
    return { ...this.sendTokens(res, tokens), user };
  }

  /**
   * Super admin login, step 1: a separate page (/admin), not linked from the company one. The right
   * password doesn't log in; it gives a short-lived pass for step 2.
   */
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } }) // 5 attempts / minute / IP
  @Post('admin/login')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Enter your code')
  adminLogin(@Body() dto: LoginDto) {
    return this.adminLogins.start(dto);
  }

  /** Step 2: the code. After the first setup it also returns the recovery codes, only this once. */
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('admin/login/verify')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Logged in')
  async verifyAdminLogin(
    @Body() dto: VerifyAdminLoginDto,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { tokens, user, recoveryCodes } = await this.adminLogins.verify(
      dto,
      meta,
    );
    return { ...this.sendTokens(res, tokens), user, recoveryCodes };
  }

  /** Driver app login: drivers only. */
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } }) // 5 attempts / minute / IP
  @Post('mobile/login')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Logged in')
  async mobileLogin(
    @Body() dto: LoginDto,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { tokens, user } = await this.auth.login(dto, 'DRIVER_APP', meta);
    return { ...this.sendTokens(res, tokens), user };
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Body() dto: RefreshTokenDto,
    @ReqMeta() meta: RequestMeta,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const rawToken = dto.refreshToken ?? this.cookie.read(req);
    const tokens = await this.auth.refresh(rawToken, meta);
    return this.sendTokens(res, tokens);
  }

  // Public: the access token may already be expired. The refresh token proves who it is.
  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Logged out')
  async logout(
    @Body() dto: RefreshTokenDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.logout(dto.refreshToken ?? this.cookie.read(req));
    this.cookie.clear(res);
  }

  @ApiBearerAuth()
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.getMe(user);
  }

  /** Own name and phone. Not for drivers: their company manages those. */
  @ApiBearerAuth()
  @Roles(UserRole.SUPER_ADMIN, UserRole.COMPANY_ADMIN)
  @Patch('me')
  @ResponseMessage('Profile updated')
  updateMe(@CurrentUser() user: AuthUser, @Body() dto: UpdateProfileDto) {
    return this.auth.updateMe(user, dto);
  }

  /** WEB: refresh token goes into the httpOnly cookie. MOBILE: into the body. */
  private sendTokens(res: Response, tokens: IssuedTokens) {
    const body = {
      accessToken: tokens.accessToken,
      expiresIn: tokens.expiresIn,
    };
    if (tokens.clientType === ClientType.MOBILE) {
      return { ...body, refreshToken: tokens.refreshToken };
    }
    this.cookie.set(res, tokens.refreshToken, tokens.refreshTokenExpiresAt);
    return body;
  }
}
