import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { UserRole } from '../../generated/prisma/client';
import { AUTH_ERRORS } from '../auth.constants';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { ROLES_KEY } from '../decorators/roles.decorator';

/** Whether a role may call the route. Without @Roles() any role may. */
export function rolesAllow(
  reflector: Reflector,
  ctx: ExecutionContext,
  role: UserRole | undefined,
): boolean {
  const roles = reflector.getAllAndOverride<UserRole[] | undefined>(ROLES_KEY, [
    ctx.getHandler(),
    ctx.getClass(),
  ]);
  return !roles?.length || (!!role && roles.includes(role));
}

/** Global guard: enforces @Roles(...). Routes without @Roles() allow any logged-in user. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (isPublic) return true; // public routes need no role, even inside a @Roles() controller

    const { user } = ctx.switchToHttp().getRequest<Request>();
    if (!rolesAllow(this.reflector, ctx, user?.role)) {
      throw new ForbiddenException(AUTH_ERRORS.FORBIDDEN_ROLE);
    }
    return true;
  }
}
