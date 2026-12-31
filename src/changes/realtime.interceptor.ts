import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Request } from 'express';
import { tap } from 'rxjs';
import type { AuthUser } from '../auth/types/auth-user';
import { RealtimeService } from './realtime.service';

/** After every request that changed something, tells the open dashboards of the same company. */
@Injectable()
export class RealtimeInterceptor implements NestInterceptor {
  constructor(private readonly realtime: RealtimeService) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const { method, user } = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>();
    const companyId = method !== 'GET' && user?.companyId;
    if (!companyId) return next.handle();
    return next.handle().pipe(tap(() => this.realtime.changed(companyId)));
  }
}
