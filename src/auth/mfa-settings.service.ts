import { Injectable } from '@nestjs/common';
import { ActivityService } from '../activity/activity.service';
import { ActivityAction } from '../generated/prisma/client';
import { mfaError, MfaFailure } from '../mfa/mfa.constants';
import { MfaService, MfaSetup } from '../mfa/mfa.service';
import { PrismaTx } from '../prisma/prisma-tx.type';
import { PrismaService } from '../prisma/prisma.service';
import { ConfirmIdentityDto } from './dto/mfa.dto';
import { SessionService } from './session.service';
import type { AuthUser } from './types/auth-user';

/** A super admin's own two-step login: change phone, or get new recovery codes. It can't be turned off. */
@Injectable()
export class MfaSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mfa: MfaService,
    private readonly sessions: SessionService,
    private readonly activity: ActivityService,
  ) {}

  async status(user: AuthUser) {
    const [credential, recoveryCodesLeft] = await Promise.all([
      this.prisma.client.mfaCredential.findUnique({
        where: { userId: user.id },
        select: { confirmedAt: true },
      }),
      this.prisma.client.mfaRecoveryCode.count({
        where: { userId: user.id, usedAt: null },
      }),
    ]);
    return { confirmedAt: credential?.confirmedAt ?? null, recoveryCodesLeft };
  }

  /** The old phone goes on working until the new one is confirmed. */
  beginPhoneChange(user: AuthUser, dto: ConfirmIdentityDto): Promise<MfaSetup> {
    return this.run(
      (tx) => this.mfa.checkWithPassword(tx, user.id, dto),
      async (tx) => {
        const { email } = await tx.user.findUniqueOrThrow({
          where: { id: user.id },
          select: { email: true },
        });
        return this.mfa.beginSetup(tx, { id: user.id, email });
      },
    );
  }

  /** Also signs out every other device: the old phone may have been stolen. */
  confirmPhoneChange(user: AuthUser, code: string): Promise<void> {
    return this.run(
      (tx) => this.mfa.confirmSetup(tx, user.id, code),
      async (tx) => {
        await this.sessions.revokeAll(user.id, { tx, except: user.sessionId });
        await this.activity.record(tx, {
          action: ActivityAction.MFA_PHONE_CHANGED,
          actorId: user.id,
        });
      },
    );
  }

  renewRecoveryCodes(
    user: AuthUser,
    dto: ConfirmIdentityDto,
  ): Promise<{ recoveryCodes: string[] }> {
    return this.run(
      (tx) => this.mfa.checkWithPassword(tx, user.id, dto),
      async (tx) => {
        await this.activity.record(tx, {
          action: ActivityAction.MFA_CODES_RENEWED,
          actorId: user.id,
        });
        return {
          recoveryCodes: await this.mfa.renewRecoveryCodes(tx, user.id),
        };
      },
    );
  }

  /** Runs `then` in the same transaction if the check passes; a failed one is saved, then thrown. */
  private async run<T>(
    check: (tx: PrismaTx) => Promise<MfaFailure | null>,
    then: (tx: PrismaTx) => Promise<T>,
  ): Promise<T> {
    const result = await this.prisma.client.$transaction(async (tx) => {
      const failure = await check(tx);
      return failure ? { failure } : { value: await then(tx) };
    });
    if (result.failure) throw mfaError(result.failure);
    return result.value;
  }
}
