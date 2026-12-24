import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../auth/types/auth-user';
import { requestContext } from '../common/request-context';
import { paginate } from '../common/responses/paginated.result';
import { Prisma, UserRole } from '../generated/prisma/client';
import { PrismaTx } from '../prisma/prisma-tx.type';
import { PrismaService } from '../prisma/prisma.service';
import { actionsOf } from './activity-type';
import { ListActivityQueryDto } from './dto/list-activity-query.dto';

type ActivityEntry = Omit<Prisma.ActivityLogUncheckedCreateInput, 'id'>;

/** What companies see instead of the name of a super admin. */
const STAFF_NAME = 'FleetNemt';

@Injectable()
export class ActivityService {
  constructor(private readonly prisma: PrismaService) {}

  /** Takes the transaction of the action itself, so neither is ever saved without the other. */
  async record(tx: PrismaTx, ...entries: ActivityEntry[]): Promise<void> {
    // Here, so no action can forget to say it was done while impersonating.
    const impersonationId = requestContext.getStore()?.impersonationId;
    await tx.activityLog.createMany({
      data: entries.map((entry) => ({ impersonationId, ...entry })),
    });
  }

  /** Newest first. A company admin only gets their own company's activity. */
  async findAll(viewer: AuthUser, query: ListActivityQueryDto) {
    const { page, limit } = query;
    const isStaff = viewer.role === UserRole.SUPER_ADMIN;
    const where = this.buildWhere(viewer, isStaff, query);

    const [rows, total] = await Promise.all([
      this.prisma.client.activityLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          action: true,
          targetName: true,
          detail: true,
          createdAt: true,
          impersonationId: true,
          actor: { select: { firstName: true, lastName: true, role: true } },
          company: { select: { id: true, name: true } },
        },
      }),
      this.prisma.client.activityLog.count({ where }),
    ]);
    const items = rows.map(({ actor, impersonationId, ...row }) => ({
      ...row,
      ...(isStaff && { impersonated: impersonationId !== null }),
      actor: {
        name:
          actor.role === UserRole.SUPER_ADMIN && !isStaff
            ? STAFF_NAME
            : `${actor.firstName} ${actor.lastName}`,
        role: actor.role,
      },
    }));
    return paginate(items, total, { page, limit });
  }

  private buildWhere(
    viewer: AuthUser,
    isStaff: boolean,
    { search, type, from, to }: ListActivityQueryDto,
  ): Prisma.ActivityLogWhereInput {
    const where: Prisma.ActivityLogWhereInput = {
      createdAt: { gte: from, lt: to },
    };
    if (!isStaff) where.companyId = viewer.companyId!; // always set for a COMPANY_ADMIN (DB CHECK)
    if (type) where.action = { in: actionsOf(type) };
    if (search) {
      const contains = { contains: search, mode: 'insensitive' as const };
      where.OR = [
        { targetName: contains },
        { detail: contains }, // e.g. the driver a vehicle was assigned to
        {
          actor: {
            // Or a company could find out a super admin's name by searching for it.
            role: isStaff ? undefined : { not: UserRole.SUPER_ADMIN },
            OR: [{ firstName: contains }, { lastName: contains }],
          },
        },
        { company: { is: { name: contains } } },
      ];
    }
    return where;
  }
}
