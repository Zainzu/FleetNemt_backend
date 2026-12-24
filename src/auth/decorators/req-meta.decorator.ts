import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';
import { RequestMeta } from '../types/request-meta';
import { requestMeta } from '../utils/request-meta.util';

/** IP and user agent of the current request: @ReqMeta() meta: RequestMeta */
export const ReqMeta = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): RequestMeta =>
    requestMeta(ctx.switchToHttp().getRequest<Request>()),
);
