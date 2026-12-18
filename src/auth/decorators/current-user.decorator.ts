import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';
import { AuthUser } from '../types/auth-user';

/** The logged-in user: @CurrentUser() user: AuthUser */
export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser => {
    const req = ctx.switchToHttp().getRequest<Request>();
    // Only missing if used on a @Public() route by mistake.
    if (!req.user) throw new UnauthorizedException();
    return req.user;
  },
);
