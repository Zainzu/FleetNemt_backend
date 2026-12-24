import { ForbiddenException, Injectable } from '@nestjs/common';
import { ActivityService } from '../activity/activity.service';
import {
  ActivityAction,
  ClientType,
  UserRole,
  VerificationPurpose,
} from '../generated/prisma/client';
import {
  MFA_SETUP_TTL_MINUTES,
  mfaError,
  MfaFailure,
} from '../mfa/mfa.constants';
import { MfaService, MfaSetup } from '../mfa/mfa.service';
import { PrismaService } from '../prisma/prisma.service';
import { inactiveReason } from './account-status';
import { ADMIN_LOGIN_TTL_MINUTES } from './auth.constants';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { VerifyAdminLoginDto } from './dto/mfa.dto';
import { EmailedLinkService } from './emailed-link.service';
import { SessionService } from './session.service';
import { LoginResult } from './types/login-result';
import { RequestMeta } from './types/request-meta';

const PURPOSE = VerificationPurpose.ADMIN_LOGIN;

export interface AdminLoginStep {
  /** Good for nothing but the next step. */
  mfaToken: string;
  /** Only the first time: the authenticator app has to be linked. */
  setup: MfaSetup | null;
}

/** Super admins log in in two steps: the password, then a code. Only the second one starts a session. */
@Injectable()
export class AdminLoginService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly links: EmailedLinkService,
    private readonly mfa: MfaService,
    private readonly sessions: SessionService,
    private readonly activity: ActivityService,
  ) {}

  async start(dto: LoginDto): Promise<AdminLoginStep> {
    const user = await this.auth.checkCredentials(dto, 'ADMIN');
    const setup = await this.prisma.client.$transaction(async (tx) => {
      await this.mfa.lock(tx, user.id);
      return (await this.mfa.isSetUp(tx, user.id))
        ? null
        : this.mfa.beginSetup(tx, user);
    });
    const minutes = setup ? MFA_SETUP_TTL_MINUTES : ADMIN_LOGIN_TTL_MINUTES;
    const mfaToken = await this.links.issue(user.id, PURPOSE, minutes / 60);
    return { mfaToken, setup };
  }

  async verify(
    { mfaToken, code }: VerifyAdminLoginDto,
    meta: RequestMeta,
  ): Promise<LoginResult & { recoveryCodes: string[] | null }> {
    const pass = await this.links.find(mfaToken, PURPOSE);
    if (!pass || pass.user.role !== UserRole.SUPER_ADMIN) {
      throw mfaError('LOGIN_EXPIRED');
    }
    const reason = inactiveReason(pass.user);
    if (reason) throw new ForbiddenException(reason);

    const { userId } = pass;
    const result = await this.prisma.client.$transaction(
      async (tx): Promise<MfaFailure | { recoveryCodes: string[] | null }> => {
        await this.mfa.lock(tx, userId);
        // Decided here, not by the first step: someone may have finished the setup meanwhile.
        const isSetUp = await this.mfa.isSetUp(tx, userId);
        const failure = isSetUp
          ? await this.mfa.check(tx, userId, code)
          : await this.mfa.confirmSetup(tx, userId, code);
        if (failure) return failure;
        // Only fails when a second request won: then nothing above may count.
        if (!(await this.links.consume(tx, pass))) {
          throw mfaError('LOGIN_EXPIRED');
        }
        await tx.user.update({
          where: { id: userId },
          data: { lastLoginAt: new Date() },
        });
        if (isSetUp) return { recoveryCodes: null };

        await this.activity.record(tx, {
          action: ActivityAction.MFA_SET_UP,
          actorId: userId,
        });
        return { recoveryCodes: await this.mfa.renewRecoveryCodes(tx, userId) };
      },
    );
    if (typeof result === 'string') throw mfaError(result);

    const tokens = await this.sessions.create(userId, ClientType.WEB, meta, {
      mfaVerified: true,
    });
    return { tokens, user: await this.auth.getProfile(userId), ...result };
  }
}
