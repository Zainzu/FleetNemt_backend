import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfiguration } from '../config/configuration.interface';
import { ClientType, VerificationPurpose } from '../generated/prisma/client';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { inactiveReason } from './account-status';
import { AUTH_ERRORS, INVITATION_TTL_HOURS } from './auth.constants';
import { AuthService } from './auth.service';
import { AcceptInvitationDto } from './dto/accept-invitation.dto';
import { EmailedLinkService } from './emailed-link.service';
import { SessionService } from './session.service';
import { LoginResult } from './types/login-result';
import { RequestMeta } from './types/request-meta';
import { hashPassword } from './utils/password.util';

const PURPOSE = VerificationPurpose.ACCOUNT_INVITATION;

interface Invitee {
  id: string;
  email: string;
  firstName: string;
}

/** Emailed links that let an invited user set their own password. */
@Injectable()
export class InvitationService {
  private readonly logger = new Logger(InvitationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly links: EmailedLinkService,
    private readonly mail: MailService,
    private readonly sessions: SessionService,
    private readonly auth: AuthService,
    private readonly config: ConfigService<AppConfiguration, true>,
  ) {}

  /** Emails a new link; older ones stop working. Returns false if the email couldn't be sent. */
  async send(user: Invitee, companyName: string): Promise<boolean> {
    const token = await this.links.issue(
      user.id,
      PURPOSE,
      INVITATION_TTL_HOURS,
    );
    // In the #fragment, so the token never reaches server or proxy logs.
    const link = `${this.config.get('app.dashboardUrl', { infer: true })}/accept-invitation#${token}`;
    try {
      await this.mail.sendCompanyInvitation(
        user.email,
        user.firstName,
        companyName,
        link,
      );
      return true;
    } catch (error) {
      this.logger.error(`Invitation email to ${user.email} failed`, error);
      return false;
    }
  }

  /** Sets the password, marks the email verified (they opened the link) and logs the user in. */
  async accept(
    { token, password }: AcceptInvitationDto,
    meta: RequestMeta,
  ): Promise<LoginResult> {
    const invalid = new BadRequestException(AUTH_ERRORS.INVALID_INVITATION);

    const code = await this.links.find(token, PURPOSE);
    if (!code) throw invalid;

    const reason = inactiveReason(code.user);
    if (reason) throw new ForbiddenException(reason);

    const passwordHash = await hashPassword(password);
    await this.prisma.client.$transaction(async (tx) => {
      if (!(await this.links.consume(tx, code))) throw invalid;
      const now = new Date();
      await tx.user.update({
        where: { id: code.userId },
        data: { passwordHash, emailVerifiedAt: now, lastLoginAt: now },
      });
    });

    const tokens = await this.sessions.create(
      code.userId,
      ClientType.WEB,
      meta,
    );
    return { tokens, user: await this.auth.getProfile(code.userId) };
  }
}
