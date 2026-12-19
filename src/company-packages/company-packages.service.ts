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
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CurrentPackage } from './types/current-package';

const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class CompanyPackagesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Activates a package for the company right away. If the company already has one
   * (running or expired) it is replaced in the same transaction, so there is never
   * more than one current package.
   */
  async purchase(
    companyId: string,
    packageId: string,
  ): Promise<CompanyPackage> {
    const pkg = await this.prisma.client.package.findFirst({
      where: { id: packageId, status: PackageStatus.ACTIVE },
    });
    if (!pkg) {
      throw new NotFoundException('Package not found or no longer available');
    }
    // Later (drivers module): reject if active drivers > pkg.maxDrivers.

    const now = new Date();
    const sameActive = await this.prisma.client.companyPackage.findFirst({
      where: { companyId, packageId, isCurrent: true, endsAt: { gt: now } },
      select: { endsAt: true },
    });
    if (sameActive) {
      throw new ConflictException(
        `You already have an active ${pkg.name} package until ${sameActive.endsAt.toISOString().slice(0, 10)}`,
      );
    }

    try {
      return await this.prisma.client.$transaction(async (tx) => {
        await tx.companyPackage.updateMany({
          where: { companyId, isCurrent: true },
          data: { isCurrent: false },
        });
        return tx.companyPackage.create({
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
}
