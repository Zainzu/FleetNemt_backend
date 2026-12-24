import { Injectable } from '@nestjs/common';
import { VerificationPurpose } from '../generated/prisma/client';
import { COMPANY_ACCESS } from './account-status';
import { PrismaService } from '../prisma/prisma.service';
import { PrismaTx } from '../prisma/prisma-tx.type';
import {
  formatRefreshToken,
  generateSecret,
  hashSecret,
  parseRefreshToken,
  secretMatches,
} from './utils/refresh-token.util';

/**
 * One-time tokens sent in emailed links: invitations and password resets. Also the pass a super admin
 * holds between the two steps of logging in, which isn't emailed.
 * A token is "<code row id>.<secret>", the same shape as a refresh token.
 */
@Injectable()
export class EmailedLinkService {
  constructor(private readonly prisma: PrismaService) {}

  /** Creates a token. Older ones for the same purpose stop working. */
  async issue(
    userId: string,
    purpose: VerificationPurpose,
    ttlHours: number,
  ): Promise<string> {
    const secret = generateSecret();
    const code = await this.prisma.client.$transaction(async (tx) => {
      await tx.verificationCode.updateMany({
        where: { userId, purpose, usedAt: null },
        data: { usedAt: new Date() },
      });
      return tx.verificationCode.create({
        data: {
          userId,
          purpose,
          codeHash: hashSecret(secret),
          expiresAt: new Date(Date.now() + ttlHours * 3_600_000),
        },
        select: { id: true },
      });
    });
    return formatRefreshToken(code.id, secret);
  }

  /** The unused, unexpired code for this token with its user, or null. */
  async find(token: string, purpose: VerificationPurpose) {
    const parsed = parseRefreshToken(token);
    if (!parsed) return null;

    const code = await this.prisma.client.verificationCode.findFirst({
      where: {
        id: parsed.sessionId,
        purpose,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: { user: { include: { company: COMPANY_ACCESS } } },
    });
    return code && secretMatches(code.codeHash, parsed.secret) ? code : null;
  }

  /**
   * Uses up the token and every other link or code this user still has, since they were sent
   * before the new password. Returns false if the same token was submitted twice and lost.
   */
  async consume(
    tx: PrismaTx,
    code: { id: string; userId: string },
  ): Promise<boolean> {
    const { count } = await tx.verificationCode.updateMany({
      where: { id: code.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (count === 0) return false;
    await this.revokeAll(tx, code.userId);
    return true;
  }

  async revokeAll(tx: PrismaTx, userId: string): Promise<void> {
    await tx.verificationCode.updateMany({
      where: { userId, usedAt: null },
      data: { usedAt: new Date() },
    });
  }
}
