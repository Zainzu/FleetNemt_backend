import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable, map } from 'rxjs';
import { RESPONSE_MESSAGE_KEY } from '../decorators/response-message.decorator';
import { PaginatedResult } from '../responses/paginated.result';
import { SuccessResponse } from '../responses/success.response';

@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const message = this.reflector.getAllAndOverride<string | undefined>(
      RESPONSE_MESSAGE_KEY,
      [context.getHandler(), context.getClass()],
    );

    return next.handle().pipe(
      map((result) => {
        // Files/streams pass through untouched
        if (result instanceof StreamableFile) return result;

        // Controller built it explicitly: send as-is
        if (result instanceof SuccessResponse) return result;

        // paginate(...) → data + meta
        if (result instanceof PaginatedResult) {
          return new SuccessResponse(result.items, message, result.meta);
        }

        // Plain return → wrap
        return new SuccessResponse(result ?? null, message);
      }),
    );
  }
}
