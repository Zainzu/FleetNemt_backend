import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { ActivityService } from '../activity/activity.service';
import { AppConfiguration } from '../config/configuration.interface';
import {
  ActivityAction,
  ClientType,
  Session,
} from '../generated/prisma/client';
import { PrismaTx } from '../prisma/prisma-tx.type';
import { PrismaService } from '../prisma/prisma.service';
import { COMPANY_ACCESS, inactiveReason, needsMfa } from './account-status';
import { AUTH_ERRORS } from './auth.constants';
import { IssuedTokens } from './types/issued-tokens';
import { JwtPayload } from './types/jwt-payload';
import { RequestMeta } from './types/request-meta';
import {
  formatRefreshToken,
  generateSecret,
  hashSecret,
  parseRefreshToken,
  secretMatches,
} from './utils/refresh-token.util';

const DAY_MS = 24 * 60 * 60 * 1000;

type SessionTokenInfo = Pick<
  Session,
  'id' | 'userId' | 'clientType' | 'expiresAt' | 'impersonationId'
>;

/** Owns the sessions table: issuing, rotating and revoking token pairs. */
@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<AppConfiguration, true>,
    private readonly activity: ActivityService,
  ) {}

  /** Starts a new session (one per device), logs it and returns its first token pair. */
  async create(
    userId: string,
    clientType: ClientType,
    meta: RequestMeta,
    { mfaVerified = false }: { mfaVerified?: boolean } = {},
  ): Promise<IssuedTokens> {
    const secret = generateSecret();
    const session = await this.prisma.client.$transaction(async (tx) => {
      const { user, ...created } = await tx.session.create({
        data: {
          userId,
          clientType,
          tokenHash: hashSecret(secret),
          expiresAt: this.refreshExpiry(clientType),
          mfaVerifiedAt: mfaVerified ? new Date() : null,
          ...meta,
        },
        include: { user: { select: { companyId: true } } },
      });
      await this.activity.record(tx, {
        action: ActivityAction.LOGGED_IN,
        actorId: userId,
        companyId: user.companyId,
      });
      return created;
    });
    return this.issueTokens(session, secret);
  }

  /** Swaps a refresh token for a new pair. The old refresh token stops working immediately. */
  async rotate(
    rawToken: string | undefined,
    meta: RequestMeta,
  ): Promise<IssuedTokens> {
    const parsed = parseRefreshToken(rawToken);
    if (!parsed) throw new UnauthorizedException(AUTH_ERRORS.SESSION_EXPIRED);

    const session = await this.prisma.client.session.findUnique({
      where: { id: parsed.sessionId },
      include: { user: { include: { company: COMPANY_ACCESS } } },
    });
    if (!session || session.revokedAt || session.expiresAt <= new Date()) {
      throw new UnauthorizedException(AUTH_ERRORS.SESSION_EXPIRED);
    }

    if (!secretMatches(session.tokenHash, parsed.secret)) {
      // A token that was already rotated is being replayed: assume it was stolen.
      await this.revokeById(session.id);
      throw new UnauthorizedException(AUTH_ERRORS.SESSION_EXPIRED);
    }

    if (needsMfa(session.user, session)) {
      await this.revokeById(session.id);
      throw new UnauthorizedException(AUTH_ERRORS.SESSION_EXPIRED);
    }

    const reason = inactiveReason(session.user);
    if (reason) {
      // Kept when only the subscription stopped: the driver is back in once it is active again.
      if (reason !== AUTH_ERRORS.NO_ACTIVE_SUBSCRIPTION) {
        await this.revokeById(session.id);
      }
      throw new UnauthorizedException(reason);
    }

    const secret = generateSecret();
    const expiresAt = this.refreshExpiry(session.clientType);
    // Conditional on the old hash: if two refreshes race, only one wins.
    const { count } = await this.prisma.client.session.updateMany({
      where: { id: session.id, tokenHash: session.tokenHash, revokedAt: null },
      data: {
        tokenHash: hashSecret(secret),
        expiresAt,
        lastUsedAt: new Date(),
        ...meta,
      },
    });
    if (count === 0) {
      throw new UnauthorizedException(AUTH_ERRORS.SESSION_EXPIRED);
    }

    return this.issueTokens({ ...session, expiresAt }, secret);
  }

  /** Ends the session this refresh token belongs to. Silent if it's already invalid. */
  async revoke(rawToken: string | undefined): Promise<void> {
    const parsed = parseRefreshToken(rawToken);
    if (!parsed) return;
    await this.prisma.client.session.updateMany({
      where: {
        id: parsed.sessionId,
        tokenHash: hashSecret(parsed.secret),
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
  }

  /**
   * Ends every session of a user, or all but `except`. Their access tokens stop working too.
   * Call this when blocking or deleting a user.
   */
  async revokeAll(
    userId: string,
    { tx, except }: { tx?: PrismaTx; except?: string } = {},
  ): Promise<void> {
    await (tx ?? this.prisma.client).session.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(except && { id: { not: except } }),
      },
      data: { revokedAt: new Date() },
    });
  }

  private async revokeById(id: string): Promise<void> {
    await this.prisma.client.session.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async issueTokens(
    session: SessionTokenInfo,
    secret: string,
  ): Promise<IssuedTokens> {
    const payload: JwtPayload = {
      sub: session.userId,
      sid: session.id,
      ...(session.impersonationId && { imp: session.impersonationId }),
    };
    return {
      accessToken: await this.jwt.signAsync(payload),
      expiresIn: this.config.get('auth.accessTtlSeconds', { infer: true }),
      refreshToken: formatRefreshToken(session.id, secret),
      refreshTokenExpiresAt: session.expiresAt,
      clientType: session.clientType,
    };
  }

  private refreshExpiry(clientType: ClientType): Date {
    const days =
      clientType === ClientType.MOBILE
        ? this.config.get('auth.refreshTtlMobileDays', { infer: true })
        : this.config.get('auth.refreshTtlWebDays', { infer: true });
    return new Date(Date.now() + days * DAY_MS);
  }
}
