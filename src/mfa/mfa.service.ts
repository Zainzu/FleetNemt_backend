import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Secret, TOTP } from 'otpauth';
import { ActivityService } from '../activity/activity.service';
import { verifyPassword } from '../auth/utils/password.util';
import { hashSecret } from '../auth/utils/refresh-token.util';
import { AppConfiguration } from '../config/configuration.interface';
import { ActivityAction, MfaCredential } from '../generated/prisma/client';
import { PrismaTx } from '../prisma/prisma-tx.type';
import {
  MFA_ATTEMPTS,
  MFA_SETUP_TTL_MINUTES,
  MfaFailure,
  RECOVERY_CODE_COUNT,
  TOTP_PERIOD_SECONDS,
} from './mfa.constants';
import { decryptSecret, encryptSecret } from './secret-cipher';

const MINUTE_MS = 60_000;

export interface MfaSetup {
  /** For the QR code. */
  uri: string;
  /** The same secret, to type in by hand. */
  secret: string;
}

/**
 * Authenticator and recovery codes. Failures are returned, not thrown: the caller must commit its
 * transaction first, or the wrong try would not be counted.
 */
@Injectable()
export class MfaService {
  private readonly logger = new Logger(MfaService.name);

  constructor(
    private readonly config: ConfigService<AppConfiguration, true>,
    private readonly activity: ActivityService,
  ) {}

  /** One check at a time per user, so parallel tries can't get past the limit or use a code twice. */
  async lock(tx: PrismaTx, userId: string): Promise<void> {
    await tx.$queryRaw`SELECT 1 FROM users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
  }

  async isSetUp(tx: PrismaTx, userId: string): Promise<boolean> {
    const count = await tx.mfaCredential.count({
      where: { userId, secret: { not: null } },
    });
    return count > 0;
  }

  /** Null if the code is right; it is used up then. Accepts a recovery code too. */
  async check(
    tx: PrismaTx,
    userId: string,
    code: string,
  ): Promise<MfaFailure | null> {
    await this.lock(tx, userId);
    const credential = await tx.mfaCredential.findUnique({ where: { userId } });
    if (!credential?.secret) return 'WRONG_CODE';
    if (this.isLocked(credential)) return 'LOCKED';

    const clean = code.replace(/[\s-]/g, '').toUpperCase();
    if (/^\d{6}$/.test(clean)) {
      const step = this.matchStep(this.open(credential.secret, userId), clean);
      if (step !== null) {
        if (step <= credential.lastUsedStep) return 'CODE_USED';
        await this.clearFailures(tx, userId, step);
        return null;
      }
    } else if (await this.useRecoveryCode(tx, userId, clean)) {
      await this.clearFailures(tx, userId);
      return null;
    }
    await this.countFailure(tx, credential);
    return 'WRONG_CODE';
  }

  /** Asks again for the password and a code. Wrong passwords count as wrong tries too. */
  async checkWithPassword(
    tx: PrismaTx,
    userId: string,
    { password, code }: { password: string; code: string },
  ): Promise<MfaFailure | null> {
    await this.lock(tx, userId);
    const credential = await tx.mfaCredential.findUnique({
      where: { userId },
      include: { user: { select: { passwordHash: true } } },
    });
    if (!credential) return 'WRONG_CODE';
    if (this.isLocked(credential)) return 'LOCKED';
    if (!(await verifyPassword(credential.user.passwordHash, password))) {
      await this.countFailure(tx, credential);
      return 'WRONG_PASSWORD';
    }
    return this.check(tx, userId, code);
  }

  /** A new secret to scan. The current one goes on working until this one is confirmed. */
  async beginSetup(
    tx: PrismaTx,
    user: { id: string; email: string },
  ): Promise<MfaSetup> {
    const secret = new Secret({ size: 20 }).base32;
    const pending = {
      pendingSecret: encryptSecret(secret, this.key, user.id),
      pendingExpiresAt: new Date(
        Date.now() + MFA_SETUP_TTL_MINUTES * MINUTE_MS,
      ),
    };
    await tx.mfaCredential.upsert({
      where: { userId: user.id },
      create: { userId: user.id, ...pending },
      update: pending,
    });
    return { secret, uri: this.totp(secret, user.email).toString() };
  }

  /** Makes the scanned secret the current one, if the code comes from it. */
  async confirmSetup(
    tx: PrismaTx,
    userId: string,
    code: string,
  ): Promise<MfaFailure | null> {
    await this.lock(tx, userId);
    const credential = await tx.mfaCredential.findUnique({ where: { userId } });
    if (
      !credential?.pendingSecret ||
      credential.pendingExpiresAt! <= new Date()
    ) {
      return 'SETUP_EXPIRED';
    }
    // Not counted as a wrong try: whoever is here was just shown the secret.
    const step = this.matchStep(
      this.open(credential.pendingSecret, userId),
      code.replace(/\s/g, ''),
    );
    if (step === null) return 'WRONG_CODE';

    await tx.mfaCredential.update({
      where: { userId },
      data: {
        secret: credential.pendingSecret,
        pendingSecret: null,
        pendingExpiresAt: null,
        confirmedAt: new Date(),
        lastUsedStep: step,
        failedAttempts: 0,
        lockedUntil: null,
      },
    });
    return null;
  }

  /** New recovery codes in plain text, to be shown once. The old ones stop working. */
  async renewRecoveryCodes(tx: PrismaTx, userId: string): Promise<string[]> {
    const codes = Array.from(
      { length: RECOVERY_CODE_COUNT },
      () => new Secret({ size: 10 }).base32, // 80 random bits, 16 characters
    );
    await tx.mfaRecoveryCode.deleteMany({ where: { userId } });
    await tx.mfaRecoveryCode.createMany({
      data: codes.map((code) => ({ userId, codeHash: hashSecret(code) })),
    });
    return codes.map((code) => code.match(/.{4}/g)!.join('-'));
  }

  private async useRecoveryCode(
    tx: PrismaTx,
    userId: string,
    code: string,
  ): Promise<boolean> {
    const { count } = await tx.mfaRecoveryCode.updateMany({
      where: { userId, codeHash: hashSecret(code), usedAt: null },
      data: { usedAt: new Date() },
    });
    if (!count) return false;
    const left = await tx.mfaRecoveryCode.count({
      where: { userId, usedAt: null },
    });
    await this.activity.record(tx, {
      action: ActivityAction.MFA_CODE_USED,
      actorId: userId,
      detail: `${left} left`,
    });
    return true;
  }

  private isLocked({ lockedUntil }: MfaCredential): boolean {
    return !!lockedUntil && lockedUntil > new Date();
  }

  private async clearFailures(
    tx: PrismaTx,
    userId: string,
    lastUsedStep?: number,
  ): Promise<void> {
    await tx.mfaCredential.update({
      where: { userId },
      data: { failedAttempts: 0, lockedUntil: null, lastUsedStep },
    });
  }

  private async countFailure(
    tx: PrismaTx,
    { userId, failedAttempts }: MfaCredential,
  ): Promise<void> {
    const locks = failedAttempts + 1 >= MFA_ATTEMPTS.MAX;
    await tx.mfaCredential.update({
      where: { userId },
      data: locks
        ? {
            failedAttempts: 0,
            lockedUntil: new Date(
              Date.now() + MFA_ATTEMPTS.LOCK_MINUTES * MINUTE_MS,
            ),
          }
        : { failedAttempts: failedAttempts + 1 },
    });
    if (locks) {
      await this.activity.record(tx, {
        action: ActivityAction.MFA_LOCKED,
        actorId: userId,
        detail: `${MFA_ATTEMPTS.MAX} wrong tries`,
      });
    }
  }

  /** The time step the code belongs to, or null. One step either way, for clocks that are a bit off. */
  private matchStep(secret: string, code: string): number | null {
    const now = Date.now();
    const delta = this.totp(secret).validate({
      token: code,
      timestamp: now,
      window: 1,
    });
    return delta === null
      ? null
      : Math.floor(now / 1000 / TOTP_PERIOD_SECONDS) + delta;
  }

  private totp(secret: string, label = ''): TOTP {
    return new TOTP({
      issuer: this.config.get('app.name', { infer: true }),
      label,
      secret,
      period: TOTP_PERIOD_SECONDS,
    }); // SHA1 and 6 digits: what every authenticator app supports
  }

  private open(stored: string, userId: string): string {
    try {
      return decryptSecret(stored, this.key, userId);
    } catch (error) {
      this.logger.error(
        'An authenticator secret could not be decrypted. Was MFA_ENCRYPTION_KEY changed? Restore it, or run mfa:reset for each super admin.',
      );
      throw error;
    }
  }

  private get key(): string {
    return this.config.get('auth.mfaEncryptionKey', { infer: true });
  }
}
