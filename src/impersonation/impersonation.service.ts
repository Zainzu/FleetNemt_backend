import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ActivityService } from '../activity/activity.service';
import type { AuthUser } from '../auth/types/auth-user';
import type { RequestMeta } from '../auth/types/request-meta';
import { verifyPassword } from '../auth/utils/password.util';
import { AppConfiguration } from '../config/configuration.interface';
import {
  ActivityAction,
  CompanyStatus,
  ImpersonationEndReason,
  ImpersonationEventType,
  UserRole,
  UserStatus,
} from '../generated/prisma/client';
import { MFA_FAILURES, mfaError, MfaFailure } from '../mfa/mfa.constants';
import { MfaService } from '../mfa/mfa.service';
import { PrismaTx } from '../prisma/prisma-tx.type';
import { PrismaService } from '../prisma/prisma.service';
import { StartImpersonationDto } from './dto/start-impersonation.dto';
import { ImpersonationAuditService } from './impersonation-audit.service';
import {
  IMPERSONATION_ERRORS,
  PASSWORD_ATTEMPTS,
} from './impersonation.constants';
import {
  endOf,
  IMPERSONATION_STATE_SELECT,
  ImpersonationEnd,
  ImpersonationState,
} from './impersonation-state';

const MINUTE_MS = 60_000;

export interface StartedImpersonation {
  companyName: string;
  expiresAt: Date;
}

/**
 * Starts and ends impersonation. It is a mode of the super admin's own login, kept on their session
 * row: the browser never holds a company, role or token it could change, and JwtAuthGuard reads the
 * mode again on every request.
 */
@Injectable()
export class ImpersonationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ImpersonationService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: ImpersonationAuditService,
    private readonly activity: ActivityService,
    private readonly mfa: MfaService,
    private readonly config: ConfigService<AppConfiguration, true>,
  ) {}

  onModuleInit() {
    // Only for the audit log: access stops by itself, JwtAuthGuard checks the time.
    this.timer = setInterval(() => {
      this.closeEnded().catch((error: unknown) =>
        this.logger.error('Closing ended impersonations failed', error),
      );
    }, MINUTE_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async start(user: AuthUser, dto: StartImpersonationDto, meta: RequestMeta) {
    const started = await this.prisma.client.$transaction<
      MfaFailure | StartedImpersonation
    >(async (tx) => {
      // One start at a time per super admin, so parallel tries can't get past the password limit.
      await tx.$queryRaw`SELECT 1 FROM users WHERE id = ${user.id}::uuid FOR NO KEY UPDATE`;

      // The guards checked this too, but it may have changed while waiting for the lock.
      const session = await tx.session.findFirst({
        where: {
          id: user.sessionId,
          userId: user.id,
          revokedAt: null,
          expiresAt: { gt: new Date() },
          impersonationId: null,
          user: {
            role: UserRole.SUPER_ADMIN,
            status: UserStatus.ACTIVE,
            deletedAt: null,
          },
        },
        select: { id: true, user: { select: { passwordHash: true } } },
      });
      if (!session) {
        throw new ConflictException(IMPERSONATION_ERRORS.ALREADY_STARTED);
      }

      if (!(await this.passwordOk(tx, user, session.user, dto, meta))) {
        return 'WRONG_PASSWORD'; // not thrown here: that would undo logging the attempt
      }
      const failure = await this.mfa.check(tx, user.id, dto.code);
      if (failure) return failure;

      const company = await tx.company.findUnique({
        where: { id: dto.companyId },
        select: { id: true, name: true, status: true },
      });
      if (!company) {
        throw new NotFoundException(IMPERSONATION_ERRORS.COMPANY_NOT_FOUND);
      }
      if (company.status !== CompanyStatus.ACTIVE) {
        throw new ConflictException(IMPERSONATION_ERRORS.COMPANY_NOT_ACTIVE);
      }

      await this.replaceOpen(tx, user.id);
      return this.open(tx, user.id, session.id, company, dto.reason, meta);
    });

    if (typeof started === 'string') throw mfaError(started);
    return started;
  }

  /** Back to the super admin's own account. Also the only way out once the time is over. */
  async exit(user: AuthUser): Promise<void> {
    const { impersonation, sessionId } = user;
    if (!impersonation) {
      throw new ForbiddenException(IMPERSONATION_ERRORS.NOT_IMPERSONATING);
    }
    await this.prisma.client.$transaction(async (tx) => {
      const state = await tx.impersonationSession.findUniqueOrThrow({
        where: { id: impersonation.id },
        select: IMPERSONATION_STATE_SELECT,
      });
      await this.close(
        tx,
        state,
        endOf(state) ?? {
          reason: ImpersonationEndReason.EXITED,
          at: new Date(),
        },
      );
      await tx.session.updateMany({
        where: { id: sessionId, impersonationId: impersonation.id },
        data: { impersonationId: null },
      });
    });
  }

  /** Writes down the end of impersonations that stopped by themselves (time, logout, blocked...). */
  async closeEnded(): Promise<void> {
    const open = await this.prisma.client.impersonationSession.findMany({
      where: { endedAt: null }, // at most one per super admin
      select: IMPERSONATION_STATE_SELECT,
    });
    for (const state of open) {
      const end = endOf(state);
      if (end) {
        await this.prisma.client.$transaction((tx) =>
          this.close(tx, state, end),
        );
      }
    }
  }

  /** False, and logged, if the password is wrong. Throws once there were too many wrong ones. */
  private async passwordOk(
    tx: PrismaTx,
    user: AuthUser,
    { passwordHash }: { passwordHash: string },
    { password, companyId }: StartImpersonationDto,
    meta: RequestMeta,
  ): Promise<boolean> {
    const windowStart = new Date(
      Date.now() - PASSWORD_ATTEMPTS.WINDOW_MINUTES * MINUTE_MS,
    );
    const failures = await tx.impersonationEvent.count({
      where: {
        type: ImpersonationEventType.START_FAILED,
        actorId: user.id,
        detail: MFA_FAILURES.WRONG_PASSWORD.message,
        createdAt: { gt: windowStart },
      },
    });
    if (failures >= PASSWORD_ATTEMPTS.MAX) {
      throw new HttpException(
        IMPERSONATION_ERRORS.TOO_MANY_ATTEMPTS,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (await verifyPassword(passwordHash, password)) return true;

    await this.audit.record(
      {
        type: ImpersonationEventType.START_FAILED,
        actorId: user.id,
        companyId,
        detail: MFA_FAILURES.WRONG_PASSWORD.message,
        ...meta,
      },
      tx,
    );
    return false;
  }

  /** A super admin has one at a time: starting here ends the one left open in another browser. */
  private async replaceOpen(tx: PrismaTx, superAdminId: string) {
    const open = await tx.impersonationSession.findMany({
      where: { superAdminId, endedAt: null },
      select: IMPERSONATION_STATE_SELECT,
    });
    for (const state of open) {
      await this.close(
        tx,
        state,
        endOf(state) ?? {
          reason: ImpersonationEndReason.REPLACED,
          at: new Date(),
        },
      );
    }
  }

  private async open(
    tx: PrismaTx,
    superAdminId: string,
    sessionId: string,
    company: { id: string; name: string },
    reason: string,
    meta: RequestMeta,
  ) {
    const startedAt = new Date();
    const minutes = this.config.get('auth.impersonationTtlMinutes', {
      infer: true,
    });
    const { id, expiresAt } = await tx.impersonationSession.create({
      data: {
        superAdminId,
        sessionId,
        companyId: company.id,
        reason,
        startedAt,
        expiresAt: new Date(startedAt.getTime() + minutes * MINUTE_MS),
        ...meta,
      },
      select: { id: true, expiresAt: true },
    });
    const { count } = await tx.session.updateMany({
      where: { id: sessionId, revokedAt: null, impersonationId: null },
      data: { impersonationId: id },
    });
    if (!count) {
      throw new ConflictException(IMPERSONATION_ERRORS.ALREADY_STARTED);
    }
    await this.audit.record(
      {
        type: ImpersonationEventType.STARTED,
        impersonationId: id,
        actorId: superAdminId,
        companyId: company.id,
        detail: reason,
        ...meta,
      },
      tx,
    );
    await this.activity.record(tx, {
      action: ActivityAction.SUPPORT_STARTED,
      actorId: superAdminId,
      companyId: company.id,
      impersonationId: id,
    });
    return { companyName: company.name, expiresAt };
  }

  /** Does nothing if it was closed meanwhile, so the end is logged once. */
  private async close(
    tx: PrismaTx,
    { id, superAdminId, companyId }: ImpersonationState,
    { reason, at }: ImpersonationEnd,
  ): Promise<void> {
    const { count } = await tx.impersonationSession.updateMany({
      where: { id, endedAt: null },
      data: { endedAt: at, endReason: reason },
    });
    if (!count) return;
    await this.audit.record(
      {
        type: ImpersonationEventType.ENDED,
        impersonationId: id,
        actorId: superAdminId,
        companyId,
        detail: reason,
      },
      tx,
    );
    await this.activity.record(tx, {
      action: ActivityAction.SUPPORT_ENDED,
      actorId: superAdminId,
      companyId,
      impersonationId: id,
      createdAt: at,
    });
  }
}
