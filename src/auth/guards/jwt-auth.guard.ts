import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { UserRole } from '../../generated/prisma/client';
import {
  endOf,
  IMPERSONATION_STATE_SELECT,
} from '../../impersonation/impersonation-state';
import {
  IMPERSONATION_ERROR_CODES,
  IMPERSONATION_ERRORS,
} from '../../impersonation/impersonation.constants';
import { PrismaService } from '../../prisma/prisma.service';
import { COMPANY_ACCESS, inactiveReason, needsMfa } from '../account-status';
import { AUTH_ERRORS } from '../auth.constants';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { JwtPayload } from '../types/jwt-payload';

/** Global guard: every route needs a valid access token unless marked @Public(). */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (isPublic) return true;

    const req = ctx.switchToHttp().getRequest<Request>();
    const [type, token] = req.headers.authorization?.split(' ') ?? [];
    if (type !== 'Bearer' || !token) {
      throw new UnauthorizedException(AUTH_ERRORS.MISSING_ACCESS_TOKEN);
    }

    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(token);
    } catch {
      throw new UnauthorizedException(AUTH_ERRORS.INVALID_ACCESS_TOKEN);
    }

    // Read role/company/status fresh, so blocking or role changes apply immediately.
    const [user, session] = await Promise.all([
      this.prisma.client.user.findUnique({
        where: { id: payload.sub },
        select: {
          id: true,
          role: true,
          companyId: true,
          status: true,
          deletedAt: true,
          company: COMPANY_ACCESS,
        },
      }),
      this.findSession(payload),
    ]);
    if (!user) throw new UnauthorizedException(AUTH_ERRORS.ACCOUNT_NOT_FOUND);

    const reason = inactiveReason(user);
    if (reason) throw new UnauthorizedException(reason);

    if (!session || needsMfa(user, session)) {
      throw new UnauthorizedException(AUTH_ERRORS.SESSION_EXPIRED);
    }

    // A token only works in the mode it was issued in, so one from before, during or after an
    // impersonation can't be used in another. Refreshing gives one for the current mode.
    const { impersonation } = session;
    if (impersonation?.id !== payload.imp) {
      throw new UnauthorizedException({
        message: IMPERSONATION_ERRORS.MODE_CHANGED,
        errorCode: IMPERSONATION_ERROR_CODES.MODE_CHANGED,
      });
    }

    req.user = {
      id: user.id,
      role: user.role,
      companyId: user.companyId,
      sessionId: session.id,
    };
    if (impersonation) {
      if (
        user.role !== UserRole.SUPER_ADMIN ||
        impersonation.superAdminId !== user.id
      ) {
        throw new UnauthorizedException(AUTH_ERRORS.SESSION_EXPIRED);
      }
      // From here on they are an admin of that one company, for every guard and service.
      const { id, companyId, startedAt, expiresAt } = impersonation;
      req.user = {
        id: user.id,
        role: UserRole.COMPANY_ADMIN,
        companyId,
        sessionId: session.id,
        impersonation: {
          id,
          startedAt,
          expiresAt,
          ended: endOf(impersonation) !== null,
        },
      };
    }
    return true;
  }

  /**
   * The login the token belongs to, or null if it has ended: signing out a device works at once, not
   * when its access token expires.
   */
  private async findSession({ sub, sid }: JwtPayload) {
    if (!sid) return null;
    return this.prisma.client.session.findFirst({
      where: {
        id: sid,
        userId: sub,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: {
        id: true,
        mfaVerifiedAt: true,
        impersonation: { select: IMPERSONATION_STATE_SELECT },
      },
    });
  }
}
