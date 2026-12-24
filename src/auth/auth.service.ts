import {
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { CompanyPackagesService } from '../company-packages/company-packages.service';
import { ImpersonationService } from '../impersonation/impersonation.service';
import { PrismaService } from '../prisma/prisma.service';
import { COMPANY_ACCESS, inactiveReason } from './account-status';
import { AUTH_ERROR_CODES, AUTH_ERRORS } from './auth.constants';
import { LOGIN_PORTALS, LoginPortal } from './client-policy';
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
    private readonly impersonation: ImpersonationService,
  ) {}

  /** Not for super admins: they need a second step, see AdminLoginService. */
  async login(
    dto: LoginDto,
    portal: Exclude<LoginPortal, 'ADMIN'>,
    meta: RequestMeta,
  ): Promise<LoginResult> {
    const user = await this.checkCredentials(dto, portal);
    await this.prisma.client.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });
    const { clientType } = LOGIN_PORTALS[portal];
    const tokens = await this.sessions.create(user.id, clientType, meta);
    return { tokens, user: await this.getProfile(user.id) };
  }

  /** The user with this email and password, if they may use this login page. Throws otherwise. */
  async checkCredentials(
    dto: LoginDto,
    portal: LoginPortal,
  ): Promise<{ id: string; email: string }> {
    const { role } = LOGIN_PORTALS[portal];
    const user = await this.prisma.client.user.findFirst({
      where: { email: dto.email, role },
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
    return { id: user.id, email: user.email };
  }

  refresh(
    rawToken: string | undefined,
    meta: RequestMeta,
  ): Promise<IssuedTokens> {
    return this.sessions.rotate(rawToken, meta);
  }

  async logout(rawToken: string | undefined): Promise<void> {
    await this.sessions.revoke(rawToken);
    await this.impersonation.closeEnded(); // logging out also ends an impersonation
  }

  /** Profile + the company's current package (null, or with isActive), so the frontend knows where to send the user. */
  async getMe(user: AuthUser) {
    const [profile, currentPackage] = await Promise.all([
      this.getProfile(user.id),
      user.companyId ? this.companyPackages.getCurrent(user.companyId) : null,
    ]);
    const { impersonation, role, companyId } = user;
    if (!impersonation) {
      return { ...profile, currentPackage, impersonation: null };
    }
    // The super admin's own name and email, so it's always clear who is really there.
    return {
      ...profile,
      role,
      companyId,
      company: await this.prisma.client.company.findUnique({
        where: { id: companyId! },
        select: PROFILE_SELECT.company.select,
      }),
      currentPackage,
      impersonation: {
        startedAt: impersonation.startedAt,
        expiresAt: impersonation.expiresAt,
        // The browser's clock may be wrong.
        secondsLeft: Math.max(
          0,
          Math.ceil((impersonation.expiresAt.getTime() - Date.now()) / 1000),
        ),
      },
    };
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
