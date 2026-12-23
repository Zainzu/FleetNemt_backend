import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { paginate } from '../common/responses/paginated.result';
import {
  CompanyPackage,
  PackageStatus,
  Prisma,
  UserRole,
  UserStatus,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PrismaTx } from '../prisma/prisma-tx.type';
import {
  COMPANY_PACKAGE_ERROR_CODES,
  COMPANY_PACKAGE_ERRORS,
} from './company-packages.constants';
import { CurrentPackage } from './types/current-package';

const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class CompanyPackagesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Activates a package for the company right away. If the company already has one
   * (running or expired) it is replaced in the same transaction, so there is never
   * more than one current package.
   *
   * A package smaller than the number of active drivers is refused while the current one is
   * running: the admin picks who to deactivate. Once it has expired they can't reach the drivers
   * page, so the purchase goes through and the drivers that don't fit are deactivated at random.
   */
  async purchase(
    companyId: string,
    packageId: string,
  ): Promise<CompanyPackage & { deactivatedDrivers: number }> {
    const pkg = await this.prisma.client.package.findFirst({
      where: { id: packageId, status: PackageStatus.ACTIVE },
    });
    if (!pkg) {
      throw new NotFoundException(COMPANY_PACKAGE_ERRORS.NOT_AVAILABLE);
    }

    try {
      return await this.prisma.client.$transaction(async (tx) => {
        // The same lock adding or activating a driver takes, so the count can't change meanwhile.
        await tx.$executeRaw`SELECT 1 FROM companies WHERE id = ${companyId}::uuid FOR UPDATE`;

        const now = new Date();
        const running = await tx.companyPackage.findFirst({
          where: { companyId, isCurrent: true, endsAt: { gt: now } },
          select: { packageId: true, endsAt: true },
        });
        if (running?.packageId === packageId) {
          throw new ConflictException(
            `You already have an active ${pkg.name} package until ${running.endsAt.toISOString().slice(0, 10)}`,
          );
        }

        const active = await tx.user.count({
          where: this.activeDriversOf(companyId),
        });
        const excess = Math.max(0, active - pkg.maxDrivers);
        if (excess && running) {
          throw new ConflictException({
            message: COMPANY_PACKAGE_ERRORS.tooManyDrivers(
              active,
              pkg.maxDrivers,
            ),
            errorCode: COMPANY_PACKAGE_ERROR_CODES.TOO_MANY_ACTIVE_DRIVERS,
          });
        }
        if (excess) await this.deactivateRandomDrivers(tx, companyId, excess);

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
          },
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

  /** The current package (running or expired), or null if the company never had one. */
  async getCurrent(companyId: string): Promise<CurrentPackage | null> {
    const current = await this.prisma.client.companyPackage.findFirst({
      where: { companyId, isCurrent: true },
    });
    if (!current) return null;
    return { ...current, isActive: current.endsAt > new Date() };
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
      where: { companyId, isCurrent: true, endsAt: { gt: new Date() } },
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

  private activeDriversOf(companyId: string) {
    return { companyId, role: UserRole.DRIVER, status: UserStatus.ACTIVE };
  }

  /** Blocks `count` randomly chosen active drivers and logs them out. */
  private async deactivateRandomDrivers(
    tx: PrismaTx,
    companyId: string,
    count: number,
  ): Promise<void> {
    const picked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM users
      WHERE "companyId" = ${companyId}::uuid
        AND role = 'DRIVER' AND status = 'ACTIVE' AND "deletedAt" IS NULL
      ORDER BY random()
      LIMIT ${count}`;
    const ids = picked.map(({ id }) => id);

    await tx.user.updateMany({
      where: { id: { in: ids } },
      data: { status: UserStatus.BLOCKED },
    });
    // Not SessionService: AuthModule imports this module, and this belongs in the transaction.
    await tx.session.updateMany({
      where: { userId: { in: ids }, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
