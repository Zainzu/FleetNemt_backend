import { Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../auth/types/auth-user';
import type { RequestMeta } from '../auth/types/request-meta';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { paginate } from '../common/responses/paginated.result';
import { ImpersonationEventType, Prisma } from '../generated/prisma/client';
import { PrismaTx } from '../prisma/prisma-tx.type';
import { PrismaService } from '../prisma/prisma.service';
import { MAX_FAILED_STARTS_LOGGED } from './impersonation.constants';
import { endOf, IMPERSONATION_STATE_SELECT } from './impersonation-state';

const HOUR_MS = 60 * 60 * 1000;
const PERSON = { select: { firstName: true, lastName: true, email: true } };

type EventEntry = Omit<
  Prisma.ImpersonationEventUncheckedCreateInput,
  'id' | 'createdAt'
>;

/** Writes and reads the impersonation audit log. The database refuses edits and deletions. */
@Injectable()
export class ImpersonationAuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(entry: EventEntry, tx?: PrismaTx): Promise<void> {
    await (tx ?? this.prisma.client).impersonationEvent.create({ data: entry });
  }

  /** Called before the request runs: if it can't be logged, it doesn't happen. */
  async recordRequest(
    user: AuthUser,
    request: { method: string; path: string; permitted: boolean },
    meta: RequestMeta,
  ): Promise<void> {
    const { method, path, permitted } = request;
    await this.record({
      type: permitted
        ? ImpersonationEventType.REQUEST
        : ImpersonationEventType.BLOCKED,
      impersonationId: user.impersonation!.id,
      actorId: user.id,
      companyId: user.companyId,
      method,
      path: path.slice(0, 300),
      ...meta,
    });
  }

  async recordFailedStart(
    entry: Pick<EventEntry, 'actorId' | 'companyId' | 'detail'>,
    meta: RequestMeta,
  ): Promise<void> {
    const recent = await this.prisma.client.impersonationEvent.count({
      where: {
        type: ImpersonationEventType.START_FAILED,
        actorId: entry.actorId ?? null,
        createdAt: { gt: new Date(Date.now() - HOUR_MS) },
      },
    });
    if (recent >= MAX_FAILED_STARTS_LOGGED) return;
    await this.record({
      type: ImpersonationEventType.START_FAILED,
      ...entry,
      ...meta,
    });
  }

  /** Every impersonation, newest first. */
  async findAll({ page, limit }: PaginationQueryDto) {
    const [rows, total] = await Promise.all([
      this.prisma.client.impersonationSession.findMany({
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          ...IMPERSONATION_STATE_SELECT,
          targetRole: true,
          reason: true,
          ipAddress: true,
          userAgent: true,
          superAdmin: {
            select: {
              ...PERSON.select,
              ...IMPERSONATION_STATE_SELECT.superAdmin.select,
            },
          },
          _count: {
            select: {
              events: { where: { type: ImpersonationEventType.BLOCKED } },
            },
          },
        },
      }),
      this.prisma.client.impersonationSession.count(),
    ]);
    const items = rows.map(({ superAdmin, company, _count, ...row }) => {
      const end = endOf({ ...row, superAdmin, company });
      return {
        id: row.id,
        superAdmin: {
          id: row.superAdminId,
          name: `${superAdmin.firstName} ${superAdmin.lastName}`,
          email: superAdmin.email,
        },
        company: { id: row.companyId, name: company.name },
        targetRole: row.targetRole,
        reason: row.reason,
        ipAddress: row.ipAddress,
        userAgent: row.userAgent,
        startedAt: row.startedAt,
        expiresAt: row.expiresAt,
        endedAt: end?.at ?? null,
        endReason: end?.reason ?? null,
        blockedCount: _count.events,
      };
    });
    return paginate(items, total, { page, limit });
  }

  /** Everything done during one impersonation, oldest first. */
  async findEvents(impersonationId: string, query: PaginationQueryDto) {
    const { page, limit } = query;
    const where = { impersonationId };
    const [items, total] = await Promise.all([
      this.prisma.client.impersonationEvent.findMany({
        where,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          type: true,
          method: true,
          path: true,
          detail: true,
          ipAddress: true,
          createdAt: true,
        },
      }),
      this.prisma.client.impersonationEvent.count({ where }),
    ]);
    // Every impersonation has at least its STARTED event.
    if (!total) throw new NotFoundException('Impersonation not found');
    return paginate(items, total, { page, limit });
  }

  async findFailedStarts({ page, limit }: PaginationQueryDto) {
    const where = { type: ImpersonationEventType.START_FAILED };
    const [rows, total] = await Promise.all([
      this.prisma.client.impersonationEvent.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          companyId: true,
          detail: true,
          ipAddress: true,
          userAgent: true,
          createdAt: true,
          actor: { select: { ...PERSON.select, role: true } },
        },
      }),
      this.prisma.client.impersonationEvent.count({ where }),
    ]);
    const companies = await this.prisma.client.company.findMany({
      where: { id: { in: rows.flatMap((r) => r.companyId ?? []) } },
      select: { id: true, name: true },
    });
    const items = rows.map(({ actor, companyId, ...row }) => ({
      ...row,
      actor: actor && {
        name: `${actor.firstName} ${actor.lastName}`,
        email: actor.email,
        role: actor.role,
      },
      company: companies.find(({ id }) => id === companyId) ?? null,
    }));
    return paginate(items, total, { page, limit });
  }
}
