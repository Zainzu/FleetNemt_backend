import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ActivityService } from '../activity/activity.service';
import type { AuthUser } from '../auth/types/auth-user';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { paginate } from '../common/responses/paginated.result';
import {
  ActivityAction,
  CompanyPackage,
  PackageAction,
  PackageStatus,
  Prisma,
  UserRole,
  UserStatus,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { lockCompany } from '../prisma/lock-company';
import { PrismaTx } from '../prisma/prisma-tx.type';
import { endAssignments } from '../vehicles/assignments';
import {
  ALLOWED_ACTIONS,
  COMPANY_PACKAGE_ERROR_CODES,
  COMPANY_PACKAGE_ERRORS,
} from './company-packages.constants';
import { UpdateSubscriptionDto } from './dto/update-subscription.dto';
import { packageStateOf, packageStateWhere } from './package-state';
import { CurrentPackage } from './types/current-package';
import { PackageState } from './types/package-state';

const DAY_MS = 24 * 60 * 60 * 1000;

const SUBSCRIPTION_ACTIVITY: Record<PackageAction, ActivityAction> = {
  ACTIVATED: ActivityAction.SUBSCRIPTION_STARTED,
  EXTENDED: ActivityAction.SUBSCRIPTION_EXTENDED,
  PAUSED: ActivityAction.SUBSCRIPTION_PAUSED,
  RESUMED: ActivityAction.SUBSCRIPTION_RESUMED,
  CANCELLED: ActivityAction.SUBSCRIPTION_CANCELLED,
};

@Injectable()
export class CompanyPackagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
  ) {}

  /**
   * Activates a package for the company right away. If the company already has one
   * (running or expired) it is replaced in the same transaction, so there is never
   * more than one current package.
   *
   * A package smaller than the number of active drivers is refused while the current one is
   * running: the admin picks who to deactivate. Once it has expired they can't reach the drivers
   * page, so the purchase goes through and the drivers that don't fit are deactivated at random.
   *
   * `actor` is the company's own admin buying, or a super admin doing it for them. A company can't
   * buy its way out of a pause; a super admin can replace a paused package.
   */
  async purchase(
    companyId: string,
    packageId: string,
    actor: Pick<AuthUser, 'id' | 'role'>,
  ): Promise<CompanyPackage & { deactivatedDrivers: number }> {
    const byStaff = actor.role === UserRole.SUPER_ADMIN;
    const pkg = await this.prisma.client.package.findFirst({
      where: { id: packageId, status: PackageStatus.ACTIVE },
    });
    if (!pkg) {
      throw new NotFoundException(COMPANY_PACKAGE_ERRORS.NOT_AVAILABLE);
    }

    try {
      return await this.prisma.client.$transaction(async (tx) => {
        // The same lock adding or activating a driver takes, so the count can't change meanwhile.
        await this.lockCompany(tx, companyId);

        const now = new Date();
        const current = await tx.companyPackage.findFirst({
          where: { companyId, isCurrent: true },
        });
        const state = packageStateOf(current);
        if (state === PackageState.PAUSED && !byStaff) {
          throw new ConflictException({
            message: COMPANY_PACKAGE_ERRORS.PAUSED,
            errorCode: COMPANY_PACKAGE_ERROR_CODES.SUBSCRIPTION_PAUSED,
          });
        }
        const running = state === PackageState.ACTIVE ? current : null;
        if (running?.packageId === packageId) {
          throw new ConflictException(
            `${byStaff ? 'This company already has' : 'You already have'} an active ${pkg.name} package until ${running.endsAt.toISOString().slice(0, 10)}`,
          );
        }

        const active = await tx.user.count({
          where: this.activeDriversOf(companyId),
        });
        const excess = Math.max(0, active - pkg.maxDrivers);
        if (excess && running) {
          throw new ConflictException({
            message: byStaff
              ? COMPANY_PACKAGE_ERRORS.companyHasTooManyDrivers(
                  active,
                  pkg.maxDrivers,
                )
              : COMPANY_PACKAGE_ERRORS.tooManyDrivers(active, pkg.maxDrivers),
            errorCode: COMPANY_PACKAGE_ERROR_CODES.TOO_MANY_ACTIVE_DRIVERS,
          });
        }
        if (excess) {
          await this.deactivateRandomDrivers(tx, companyId, excess, actor.id);
        }

        await tx.companyPackage.updateMany({
          where: { companyId, isCurrent: true },
          data: { isCurrent: false },
        });
        const created = await tx.companyPackage.create({
          data: {
            companyId,
            packageId: pkg.id,
            packageName: pkg.name,
            maxDrivers: pkg.maxDrivers,
            durationDays: pkg.durationDays,
            priceCents: pkg.priceCents,
            startsAt: now,
            endsAt: new Date(now.getTime() + pkg.durationDays * DAY_MS),
            ...(byStaff && {
              changes: {
                create: {
                  action: PackageAction.ACTIVATED,
                  endsAt: new Date(now.getTime() + pkg.durationDays * DAY_MS),
                  changedById: actor.id,
                },
              },
            }),
          },
        });
        await this.activity.record(tx, {
          action: ActivityAction.SUBSCRIPTION_STARTED,
          actorId: actor.id,
          companyId,
          targetName: pkg.name,
        });
        return { ...created, deactivatedDrivers: excess };
      });
    } catch (error) {
      // Two purchases at the same moment: the one-current index rejects the second.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Another package change is in progress, please try again',
        );
      }
      throw error;
    }
  }

  /**
   * Extends, pauses, resumes or cancels the current package and records who did it and why.
   * Pausing and cancelling lock out the company's drivers on their next request.
   */
  updateSubscription(
    companyId: string,
    { action, days, reason }: UpdateSubscriptionDto,
    changedById: string,
  ): Promise<CurrentPackage> {
    return this.prisma.client.$transaction(async (tx) => {
      await this.lockCompany(tx, companyId);
      const current = await tx.companyPackage.findFirst({
        where: { companyId, isCurrent: true },
      });
      const state = packageStateOf(current);
      if (!current || !ALLOWED_ACTIONS[state].includes(action)) {
        throw new ConflictException(
          COMPANY_PACKAGE_ERRORS.actionNotAllowed(state, action),
        );
      }

      const now = new Date();
      const data: Prisma.CompanyPackageUpdateInput = {};
      if (action === PackageAction.PAUSED) data.pausedAt = now;
      if (action === PackageAction.CANCELLED) data.cancelledAt = now;
      if (action === PackageAction.RESUMED) {
        const paused = now.getTime() - current.pausedAt!.getTime();
        data.pausedAt = null;
        data.endsAt = new Date(current.endsAt.getTime() + paused);
      }
      if (action === PackageAction.EXTENDED) {
        // An expired package gets its days from today, not from the day it ran out.
        const from =
          state === PackageState.EXPIRED ? now.getTime() : +current.endsAt;
        data.endsAt = new Date(from + days! * DAY_MS);
      }

      const updated = await tx.companyPackage.update({
        where: { id: current.id },
        data,
      });
      await tx.companyPackageChange.create({
        data: {
          companyPackageId: current.id,
          action,
          days: action === PackageAction.EXTENDED ? days : null,
          endsAt: updated.endsAt,
          reason: reason || null,
          changedById,
        },
      });
      await this.activity.record(tx, {
        action: SUBSCRIPTION_ACTIVITY[action],
        actorId: changedById,
        companyId,
        targetName: current.packageName,
        detail:
          action === PackageAction.EXTENDED
            ? `${days} ${days === 1 ? 'day' : 'days'} added`
            : null,
      });
      return this.withState(updated);
    });
  }

  /** What super admins did to the company's packages, newest first. */
  async findChanges(companyId: string, { page, limit }: PaginationQueryDto) {
    const where = { companyPackage: { companyId } };
    const [items, total] = await Promise.all([
      this.prisma.client.companyPackageChange.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          action: true,
          days: true,
          endsAt: true,
          reason: true,
          createdAt: true,
          companyPackage: { select: { packageName: true } },
          changedBy: { select: { id: true, firstName: true, lastName: true } },
        },
      }),
      this.prisma.client.companyPackageChange.count({ where }),
    ]);
    return paginate(
      items.map(({ companyPackage, ...change }) => ({
        ...change,
        packageName: companyPackage.packageName,
      })),
      total,
      { page, limit },
    );
  }

  /** The current package in any state, or null if the company never had one. */
  async getCurrent(companyId: string): Promise<CurrentPackage | null> {
    const current = await this.prisma.client.companyPackage.findFirst({
      where: { companyId, isCurrent: true },
    });
    return current && this.withState(current);
  }

  /** Drivers using a seat. Works without an active package, unlike the drivers endpoints. */
  async getDriverUsage(companyId: string): Promise<{ activeDrivers: number }> {
    const activeDrivers = await this.prisma.client.user.count({
      where: this.activeDriversOf(companyId),
    });
    return { activeDrivers };
  }

  async hasActivePackage(companyId: string): Promise<boolean> {
    const count = await this.prisma.client.companyPackage.count({
      where: { companyId, ...packageStateWhere(PackageState.ACTIVE) },
    });
    return count > 0;
  }

  async findAll(companyId: string, { page, limit }: PaginationQueryDto) {
    const where: Prisma.CompanyPackageWhereInput = { companyId };
    const [items, total] = await Promise.all([
      this.prisma.client.companyPackage.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.client.companyPackage.count({ where }),
    ]);
    return paginate(items, total, { page, limit });
  }

  private withState(row: CompanyPackage): CurrentPackage {
    const state = packageStateOf(row);
    return { ...row, state, isActive: state === PackageState.ACTIVE };
  }

  /** Makes package and driver changes of one company wait for each other. */
  private async lockCompany(tx: PrismaTx, companyId: string): Promise<void> {
    if (!(await lockCompany(tx, companyId))) {
      throw new NotFoundException(COMPANY_PACKAGE_ERRORS.COMPANY_NOT_FOUND);
    }
  }

  private activeDriversOf(companyId: string) {
    return { companyId, role: UserRole.DRIVER, status: UserStatus.ACTIVE };
  }

  /** Blocks `count` randomly chosen active drivers and logs them out. */
  private async deactivateRandomDrivers(
    tx: PrismaTx,
    companyId: string,
    count: number,
    actorId: string,
  ): Promise<void> {
    const picked = await tx.$queryRaw<
      { id: string; firstName: string; lastName: string }[]
    >`
      SELECT id, "firstName", "lastName" FROM users
      WHERE "companyId" = ${companyId}::uuid
        AND role = 'DRIVER' AND status = 'ACTIVE' AND "deletedAt" IS NULL
      ORDER BY random()
      LIMIT ${count}`;
    const ids = picked.map(({ id }) => id);

    await tx.user.updateMany({
      where: { id: { in: ids } },
      data: { status: UserStatus.BLOCKED },
    });
    await endAssignments(tx, { driverId: { in: ids } });
    // Not SessionService: AuthModule imports this module, and this belongs in the transaction.
    await tx.session.updateMany({
      where: { userId: { in: ids }, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.activity.record(
      tx,
      ...picked.map(({ firstName, lastName }) => ({
        action: ActivityAction.DRIVER_DEACTIVATED,
        actorId,
        companyId,
        targetName: `${firstName} ${lastName}`,
        detail: 'Over the limit of the new package',
      })),
    );
  }
}
