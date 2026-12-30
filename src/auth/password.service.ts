import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfiguration } from '../config/configuration.interface';
import { UserRole, VerificationPurpose } from '../generated/prisma/client';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { AUTH_ERRORS, PASSWORD_RESET } from './auth.constants';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { EmailedLinkService } from './emailed-link.service';
import { SessionService } from './session.service';
import { AuthUser } from './types/auth-user';
import { hashPassword, verifyPassword } from './utils/password.util';
import { VerificationCodeService } from './verification-code.service';

const PURPOSE = VerificationPurpose.PASSWORD_RESET;
const CODE_PURPOSE = VerificationPurpose.PASSWORD_RESET_CODE;

/** Forgotten and changed passwords, for every role. */
@Injectable()
export class PasswordService {
  private readonly logger = new Logger(PasswordService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly links: EmailedLinkService,
    private readonly codes: VerificationCodeService,
    private readonly mail: MailService,
    private readonly sessions: SessionService,
    private readonly config: ConfigService<AppConfiguration, true>,
  ) {}

  /**
   * Emails a reset link if the account exists. Runs in the background and reports nothing:
   * neither the reply nor its timing may reveal whether an email is registered.
   */
  requestReset(email: string): void {
    this.sendResetLink(email).catch((error: unknown) =>
      this.logger.error(`Password reset email to ${email} failed`, error),
    );
  }

  /** The driver app's version: a 6-digit code to type in, instead of a link to the dashboard. */
  requestResetCode(email: string): void {
    this.sendResetCode(email).catch((error: unknown) =>
      this.logger.error(`Password reset code to ${email} failed`, error),
    );
  }

  /** Swaps a correct code for a short-lived token for reset(). */
  async verifyResetCode({
    email,
    code,
  }: VerifyEmailDto): Promise<{ token: string }> {
    const driver = await this.findDriver(email);
    // Same error as a wrong code: don't reveal whether the account exists.
    if (!driver) throw new BadRequestException(AUTH_ERRORS.INVALID_CODE);

    await this.codes.verify(driver.id, CODE_PURPOSE, code);
    const token = await this.links.issue(
      driver.id,
      PURPOSE,
      PASSWORD_RESET.AFTER_CODE_TTL_MINUTES / 60,
    );
    return { token };
  }

  /** Sets the new password and signs the user out everywhere. They log in with it themselves. */
  async reset({
    token,
    password,
  }: ResetPasswordDto): Promise<{ role: UserRole }> {
    const invalid = new BadRequestException(AUTH_ERRORS.INVALID_RESET_LINK);

    const code = await this.links.find(token, PURPOSE);
    if (!code || code.user.deletedAt) throw invalid;

    const passwordHash = await hashPassword(password);
    await this.prisma.client.$transaction(async (tx) => {
      if (!(await this.links.consume(tx, code))) throw invalid;
      await tx.user.update({
        where: { id: code.userId },
        data: {
          passwordHash,
          // Opening the link proves the address is theirs.
          emailVerifiedAt: code.user.emailVerifiedAt ?? new Date(),
        },
      });
      await this.sessions.revokeAll(code.userId, { tx });
    });
    return { role: code.user.role };
  }

  /** Signs out every other device; the one making the change stays logged in. */
  async change(
    user: AuthUser,
    { currentPassword, newPassword }: ChangePasswordDto,
  ): Promise<void> {
    const { passwordHash: oldHash } =
      await this.prisma.client.user.findUniqueOrThrow({
        where: { id: user.id },
        select: { passwordHash: true },
      });
    // 400, not 401: the session is fine, so clients must not try to refresh it.
    if (!(await verifyPassword(oldHash, currentPassword))) {
      throw new BadRequestException(AUTH_ERRORS.WRONG_PASSWORD);
    }
    if (currentPassword === newPassword) {
      throw new BadRequestException(AUTH_ERRORS.SAME_PASSWORD);
    }

    const passwordHash = await hashPassword(newPassword);
    await this.prisma.client.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash } });
      await this.links.revokeAll(tx, user.id);
      await this.sessions.revokeAll(user.id, { tx, except: user.sessionId });
    });
  }

  private findDriver(email: string) {
    return this.prisma.client.user.findFirst({
      where: { email, role: UserRole.DRIVER },
      select: { id: true, firstName: true },
    });
  }

  private async sendResetCode(email: string): Promise<void> {
    const driver = await this.findDriver(email);
    if (!driver) return;
    if ((await this.codes.secondsUntilResend(driver.id, CODE_PURPOSE)) > 0) {
      return;
    }
    const code = await this.codes.issue(driver.id, CODE_PURPOSE);
    await this.mail.sendPasswordResetCode(email, driver.firstName, code);
  }

  private async sendResetLink(email: string): Promise<void> {
    const user = await this.prisma.client.user.findFirst({
      where: { email },
      select: { id: true, firstName: true },
    });
    if (!user) return;

    const cooldownStart = new Date(
      Date.now() - PASSWORD_RESET.RESEND_COOLDOWN_SECONDS * 1000,
    );
    const recent = await this.prisma.client.verificationCode.count({
      where: {
        userId: user.id,
        purpose: PURPOSE,
        createdAt: { gt: cooldownStart },
      },
    });
    if (recent > 0) return;

    const token = await this.links.issue(
      user.id,
      PURPOSE,
      PASSWORD_RESET.TTL_HOURS,
    );
    // In the #fragment, so the token never reaches server or proxy logs.
    const link = `${this.config.get('app.dashboardUrl', { infer: true })}/reset-password#${token}`;
    await this.mail.sendPasswordReset(email, user.firstName, link);
  }
}
