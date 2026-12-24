import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { ErrorResponse } from '../responses/error.response';

@Catch() // no argument = catch everything, not just HttpException
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();

    let statusCode: number = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Internal server error';
    let errorCode: string | undefined;

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      message = this.extractMessage(exception);
      errorCode = this.extractErrorCode(exception);
    }

    // Log anything that's our fault (5xx), with the stack.
    // 4xx are client mistakes; no need to fill logs with them.
    if (statusCode >= 500) {
      this.logger.error(
        `${req.method} ${req.originalUrl}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    res
      .status(statusCode)
      .json(new ErrorResponse(statusCode, message, errorCode));
  }

  /**
   * getResponse() is either:
   *  - a string:  throw new HttpException('text', status)
   *  - an object: { message, error, statusCode }  (Nest's default, and ValidationPipe's)
   */
  protected extractMessage(exception: HttpException): string | string[] {
    const body = exception.getResponse();
    if (typeof body === 'string') return body;

    const { message } = body as { message?: string | string[] };
    return message ?? exception.message;
  }

  /** Set when thrown as: new ForbiddenException({ message, errorCode }) */
  protected extractErrorCode(exception: HttpException): string | undefined {
    const body = exception.getResponse();
    if (typeof body === 'string') return undefined;
    return (body as { errorCode?: string }).errorCode;
  }
}
