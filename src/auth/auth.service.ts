import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { inactiveReason } from './account-status';
import { AUTH_ERRORS } from './auth.constants';
import { LoginDto } from './dto/login.dto';
import { PROFILE_SELECT, UserProfile } from './selects/profile.select';
import { SessionService } from './session.service';
import { IssuedTokens } from './types/issued-tokens';
import { LoginResult } from './types/login-result';
import { RequestMeta } from './types/request-meta';
import { verifyPassword } from './utils/password.util';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
  ) {}

  async login(dto: LoginDto, meta: RequestMeta): Promise<LoginResult> {
    const user = await this.prisma.client.user.findFirst({
      where: { email: dto.email },
      include: { company: true },
    });

    const passwordOk = await verifyPassword(user?.passwordHash, dto.password);
    if (!user || !passwordOk) {
      throw new UnauthorizedException(AUTH_ERRORS.INVALID_CREDENTIALS);
    }

    const reason = inactiveReason(user);
    if (reason) throw new ForbiddenException(reason);

    await this.prisma.client.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const tokens = await this.sessions.create(user.id, dto.clientType, meta);
    return { tokens, user: await this.getProfile(user.id) };
  }

  refresh(
    rawToken: string | undefined,
    meta: RequestMeta,
  ): Promise<IssuedTokens> {
    return this.sessions.rotate(rawToken, meta);
  }

  logout(rawToken: string | undefined): Promise<void> {
    return this.sessions.revoke(rawToken);
  }

  logoutAll(userId: string): Promise<void> {
    return this.sessions.revokeAll(userId);
  }

  async getProfile(userId: string): Promise<UserProfile> {
    const user = await this.prisma.client.user.findUnique({
      where: { id: userId },
      select: PROFILE_SELECT,
    });
    if (!user) throw new UnauthorizedException(AUTH_ERRORS.ACCOUNT_NOT_FOUND);
    return user;
  }
}
