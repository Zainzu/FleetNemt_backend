import { ArgumentsHost, Catch, HttpException, Logger } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { Request } from 'express';
import { requestMeta } from '../../auth/utils/request-meta.util';
import { AllExceptionsFilter } from '../../common/filters/all-exceptions.filter';
import { ImpersonationAuditService } from '../impersonation-audit.service';
import { MFA_FAILURES } from '../../mfa/mfa.constants';

/**
 * Logs every refused start, whoever tried and whichever check refused it: a filter also sees the
 * errors of the guards. Then replies as usual.
 */
@Catch(HttpException)
export class FailedStartFilter extends AllExceptionsFilter {
  private readonly auditLogger = new Logger(FailedStartFilter.name);

  constructor(private readonly audit: ImpersonationAuditService) {
    super();
  }

  catch(exception: HttpException, host: ArgumentsHost) {
    void this.log(exception, host.switchToHttp().getRequest<Request>())
      .catch((error: unknown) =>
        this.auditLogger.error('Logging a failed start failed', error),
      )
      .finally(() => super.catch(exception, host));
  }

  private async log(exception: HttpException, req: Request): Promise<void> {
    // The service logs these itself: it counts them.
    if (
      this.extractErrorCode(exception) === MFA_FAILURES.WRONG_PASSWORD.errorCode
    ) {
      return;
    }
    const body = req.body as { companyId?: unknown } | undefined;
    const companyId = body?.companyId;
    await this.audit.recordFailedStart(
      {
        actorId: req.user?.id,
        companyId:
          typeof companyId === 'string' && isUUID(companyId) ? companyId : null,
        detail: String(this.extractMessage(exception)).slice(0, 300),
      },
      requestMeta(req),
    );
  }
}
