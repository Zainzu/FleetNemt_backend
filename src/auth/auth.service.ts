import {
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { CompanyPackagesService } from '../company-packages/company-packages.service';
import { ClientType } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { COMPANY_ACCESS, inactiveReason } from './account-status';
import { AUTH_ERROR_CODES, AUTH_ERRORS } from './auth.constants';
import { CLIENT_ROLES } from './client-policy';
import { LoginDto } from './dto/login.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { EmailVerificationService } from './email-verification.service';
import { PROFILE_SELECT, UserProfile } from './selects/profile.select';
import { AuthUser } from './types/auth-user';
import { SessionService } from './session.service';
import { IssuedTokens } from './types/issued-tokens';
import { LoginResult } from './types/login-result';
import { RequestMeta } from './types/request-meta';
import { verifyPassword } from './utils/password.util';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly emailVerification: EmailVerificationService,
    private readonly companyPackages: CompanyPackagesService,
  ) {}

  async login(
    dto: LoginDto,
    clientType: ClientType,
    meta: RequestMeta,
  ): Promise<LoginResult> {
    const user = await this.prisma.client.user.findFirst({
      where: { email: dto.email, role: { in: CLIENT_ROLES[clientType] } },
      include: { company: COMPANY_ACCESS },
    });

    const passwordOk = await verifyPassword(user?.passwordHash, dto.password);
    if (!user || !passwordOk) {
      throw new UnauthorizedException(AUTH_ERRORS.INVALID_CREDENTIALS);
    }

    if (!user.emailVerifiedAt) {
      // Email a fresh code (unless one went out within the cooldown); the frontend
      // sees errorCode and opens the verify page with this email.
      await this.emailVerification
        .send(user.id, user.email)
        .catch((error: unknown) =>
          this.logger.error(
            `Verification email to ${user.email} failed`,
            error,
          ),
        );
      throw new ForbiddenException({
        message: AUTH_ERRORS.EMAIL_NOT_VERIFIED,
        errorCode: AUTH_ERROR_CODES.EMAIL_NOT_VERIFIED,
      });
    }

    const reason = inactiveReason(user);
    if (reason) throw new ForbiddenException(reason);

    await this.prisma.client.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const tokens = await this.sessions.create(user.id, clientType, meta);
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

  /** Profile + the company's current package (null, or with isActive), so the frontend knows where to send the user. */
  async getMe(user: AuthUser) {
    const [profile, currentPackage] = await Promise.all([
      this.getProfile(user.id),
      user.companyId ? this.companyPackages.getCurrent(user.companyId) : null,
    ]);
    return { ...profile, currentPackage };
  }

  async updateMe(user: AuthUser, { phone, ...names }: UpdateProfileDto) {
    await this.prisma.client.user.update({
      where: { id: user.id },
      data: { ...names, phone: phone === '' ? null : phone },
    });
    return this.getMe(user);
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
