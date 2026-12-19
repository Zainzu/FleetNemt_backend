import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ClientType, Prisma, UserRole } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AUTH_ERROR_CODES, AUTH_ERRORS } from './auth.constants';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { EmailVerificationService } from './email-verification.service';
import { SessionService } from './session.service';
import { LoginResult } from './types/login-result';
import { RequestMeta } from './types/request-meta';
import { hashPassword } from './utils/password.util';

/** Company admin sign-up: register → email code → verify (and log in). */
@Injectable()
export class RegistrationService {
  private readonly logger = new Logger(RegistrationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailVerification: EmailVerificationService,
    private readonly sessions: SessionService,
    private readonly auth: AuthService,
  ) {}

  /** Creates the company and its admin in one statement, then emails a code. */
  async register(dto: RegisterDto): Promise<{ email: string }> {
    let userId: string;
    try {
      const user = await this.prisma.client.user.create({
        data: {
          firstName: dto.firstName,
          lastName: dto.lastName,
          email: dto.email,
          phone: dto.phone,
          passwordHash: await hashPassword(dto.password),
          role: UserRole.COMPANY_ADMIN,
          company: {
            create: { name: dto.companyName, address: dto.companyAddress },
          },
        },
        select: { id: true },
      });
      userId = user.id;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(AUTH_ERRORS.EMAIL_TAKEN);
      }
      throw error;
    }

    try {
      await this.emailVerification.send(userId, dto.email);
    } catch (error) {
      // The account exists; the user can press "Resend code".
      this.logger.error(`Verification email to ${dto.email} failed`, error);
    }
    return { email: dto.email };
  }

  /** Checks the code, marks the email verified and starts a web session (no second login). */
  async verifyEmail(
    dto: VerifyEmailDto,
    meta: RequestMeta,
  ): Promise<LoginResult> {
    const user = await this.prisma.client.user.findFirst({
      where: { email: dto.email, emailVerifiedAt: null },
      select: { id: true },
    });
    // Same error as a wrong code: don't reveal whether the email exists or is already verified.
    if (!user) throw new BadRequestException(AUTH_ERRORS.INVALID_CODE);

    await this.emailVerification.verify(user.id, dto.code);
    await this.prisma.client.user.update({
      where: { id: user.id },
      data: { emailVerifiedAt: new Date(), lastLoginAt: new Date() },
    });

    const tokens = await this.sessions.create(user.id, ClientType.WEB, meta);
    return { tokens, user: await this.auth.getProfile(user.id) };
  }

  /**
   * Sends a new code to an unverified account. 429 if one was sent within the cooldown,
   * 400 EMAIL_ALREADY_VERIFIED if the account is already verified (nothing is sent).
   * Unknown emails get the normal success reply.
   */
  async resendCode(email: string): Promise<void> {
    const user = await this.prisma.client.user.findFirst({
      where: { email },
      select: { id: true, emailVerifiedAt: true },
    });
    if (!user) return;

    if (user.emailVerifiedAt) {
      throw new BadRequestException({
        message: AUTH_ERRORS.EMAIL_ALREADY_VERIFIED,
        errorCode: AUTH_ERROR_CODES.EMAIL_ALREADY_VERIFIED,
      });
    }

    const wait = await this.emailVerification.send(user.id, email);
    if (wait > 0) {
      throw new HttpException(
        `Please wait ${wait} seconds before requesting a new code`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
