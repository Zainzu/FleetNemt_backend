import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { inactiveReason } from '../account-status';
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
    const [user, signedOut] = await Promise.all([
      this.prisma.client.user.findUnique({
        where: { id: payload.sub },
        select: {
          id: true,
          role: true,
          companyId: true,
          status: true,
          deletedAt: true,
          company: { select: { status: true, deletedAt: true } },
        },
      }),
      this.isSignedOut(payload),
    ]);
    if (!user) throw new UnauthorizedException(AUTH_ERRORS.ACCOUNT_NOT_FOUND);

    const reason = inactiveReason(user);
    if (reason) throw new UnauthorizedException(reason);

    if (signedOut) throw new UnauthorizedException(AUTH_ERRORS.SESSION_EXPIRED);

    req.user = {
      id: user.id,
      role: user.role,
      companyId: user.companyId,
      sessionId: payload.sid,
    };
    return true;
  }

  /** So signing out a device works at once, not when its access token expires. */
  private async isSignedOut({ sub, sid }: JwtPayload): Promise<boolean> {
    if (!sid) return false;
    const session = await this.prisma.client.session.findUnique({
      where: { id: sid },
      select: { userId: true, revokedAt: true },
    });
    return !session || session.userId !== sub || session.revokedAt !== null;
  }
}
