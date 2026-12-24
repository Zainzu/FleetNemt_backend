import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { rolesAllow } from '../../auth/guards/roles.guard';
import { requestMeta } from '../../auth/utils/request-meta.util';
import { requestContext } from '../../common/request-context';
import {
  ALLOW_WHILE_IMPERSONATING_KEY,
  AllowWhileImpersonatingOptions,
} from '../decorators/allow-while-impersonating.decorator';
import { ImpersonationAuditService } from '../impersonation-audit.service';
import {
  IMPERSONATION_ERROR_CODES,
  IMPERSONATION_ERRORS,
} from '../impersonation.constants';

const READING = ['GET', 'HEAD'];

/**
 * Global guard between JwtAuthGuard and RolesGuard; does nothing for anyone not impersonating.
 * Refuses everything once the impersonation has ended, and before that every change not marked
 * @AllowWhileImpersonating(). Logs each request before it runs.
 */
@Injectable()
export class ImpersonationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly audit: ImpersonationAuditService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<Request>();
    const { user } = req;
    if (!user?.impersonation) return true;

    // On the route itself only, so one decorator can't open up a whole controller.
    const allow = this.reflector.get<
      AllowWhileImpersonatingOptions | undefined
    >(ALLOW_WHILE_IMPERSONATING_KEY, ctx.getHandler());
    if (user.impersonation.ended && !allow?.evenEnded) {
      throw new ForbiddenException({
        message: IMPERSONATION_ERRORS.ENDED,
        errorCode: IMPERSONATION_ERROR_CODES.ENDED,
      });
    }

    const permitted =
      rolesAllow(this.reflector, ctx, user.role) &&
      (READING.includes(req.method) || !!allow);
    await this.audit.recordRequest(
      user,
      // Without the query string: it can hold names someone searched for.
      { method: req.method, path: req.originalUrl.split('?')[0], permitted },
      requestMeta(req),
    );
    if (!permitted) {
      throw new ForbiddenException({
        message: IMPERSONATION_ERRORS.BLOCKED,
        errorCode: IMPERSONATION_ERROR_CODES.BLOCKED,
      });
    }

    const context = requestContext.getStore();
    if (context) context.impersonationId = user.impersonation.id;
    return true;
  }
}
