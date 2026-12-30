import { BadRequestException, Injectable } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { VerificationPurpose } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AUTH_ERRORS, VERIFICATION_CODE } from './auth.constants';
import { hashSecret, secretMatches } from './utils/refresh-token.util';

/** Issues and checks the 6-digit codes we email to users. */
@Injectable()
export class VerificationCodeService {
  constructor(private readonly prisma: PrismaService) {}

  /** Creates a new code (older unused ones stop working) and returns it in plain text, to be emailed. */
  async issue(userId: string, purpose: VerificationPurpose): Promise<string> {
    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');

    await this.prisma.client.verificationCode.updateMany({
      where: { userId, purpose, usedAt: null },
      data: { usedAt: new Date() },
    });
    await this.prisma.client.verificationCode.create({
      data: {
        userId,
        purpose,
        codeHash: hashSecret(code),
        expiresAt: new Date(
          Date.now() + VERIFICATION_CODE.TTL_MINUTES * 60 * 1000,
        ),
      },
    });
    return code;
  }

  /** Throws 400 unless the code is the latest one, unexpired, unused and under the attempt limit. */
  async verify(
    userId: string,
    purpose: VerificationPurpose,
    code: string,
  ): Promise<void> {
    const record = await this.prisma.client.verificationCode.findFirst({
      where: { userId, purpose, usedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!record || record.expiresAt <= new Date()) {
      throw new BadRequestException(AUTH_ERRORS.INVALID_CODE);
    }

    // Counted before looking at the code, so guesses sent at the same time can't pass the limit.
    const attempt = await this.prisma.client.verificationCode.updateMany({
      where: {
        id: record.id,
        attempts: { lt: VERIFICATION_CODE.MAX_ATTEMPTS },
      },
      data: { attempts: { increment: 1 } },
    });
    if (attempt.count === 0 || !secretMatches(record.codeHash, code)) {
      throw new BadRequestException(AUTH_ERRORS.INVALID_CODE);
    }

    const use = await this.prisma.client.verificationCode.updateMany({
      where: { id: record.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (use.count === 0) {
      throw new BadRequestException(AUTH_ERRORS.INVALID_CODE);
    }
  }

  /** Seconds left before another code may be sent (0 = may send now). */
  async secondsUntilResend(
    userId: string,
    purpose: VerificationPurpose,
  ): Promise<number> {
    const last = await this.prisma.client.verificationCode.findFirst({
      where: { userId, purpose },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    if (!last) return 0;
    const remainingMs =
      VERIFICATION_CODE.RESEND_COOLDOWN_SECONDS * 1000 -
      (Date.now() - last.createdAt.getTime());
    return remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
  }
}
