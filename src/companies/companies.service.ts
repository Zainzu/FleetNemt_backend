import { Injectable, NotFoundException } from '@nestjs/common';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { paginate } from '../common/responses/paginated.result';
import { CompanyPackagesService } from '../company-packages/company-packages.service';
import { CompanyStatus, Prisma, UserRole } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ListCompaniesQueryDto } from './dto/list-companies-query.dto';
import { PackageState } from './types/package-state';

/** Company admins that aren't soft-deleted (relation includes skip the soft-delete filter). */
const LIVE_ADMINS = {
  role: UserRole.COMPANY_ADMIN,
  deletedAt: null,
} satisfies Prisma.UserWhereInput;

const ADMIN_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  status: true,
  emailVerifiedAt: true,
  lastLoginAt: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

const CURRENT_PACKAGE_SELECT = {
  packageName: true,
  maxDrivers: true,
  startsAt: true,
  endsAt: true,
} satisfies Prisma.CompanyPackageSelect;

/** Super admin view of companies. */
@Injectable()
export class CompaniesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly companyPackages: CompanyPackagesService,
  ) {}

  async findAll(query: ListCompaniesQueryDto) {
    const { page, limit } = query;
    const where = this.buildWhere(query);

    const [companies, total] = await Promise.all([
      this.prisma.client.company.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          name: true,
          status: true,
          createdAt: true,
          users: {
            where: LIVE_ADMINS,
            orderBy: { createdAt: 'asc' },
            take: 1, // the company's first admin
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              phone: true,
            },
          },
          companyPackages: {
            where: { isCurrent: true },
            take: 1,
            select: CURRENT_PACKAGE_SELECT,
          },
        },
      }),
      this.prisma.client.company.count({ where }),
    ]);

    const items = companies.map(({ users, companyPackages, ...company }) => {
      const current = companyPackages[0] ?? null;
      return {
        ...company,
        admin: users[0] ?? null,
        currentPackage: current,
        packageState: this.packageStateOf(current),
      };
    });
    return paginate(items, total, { page, limit });
  }

  async findOne(id: string) {
    const company = await this.prisma.client.company.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        address: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        users: {
          where: LIVE_ADMINS,
          orderBy: { createdAt: 'asc' },
          select: ADMIN_SELECT,
        },
      },
    });
    if (!company) throw new NotFoundException('Company not found');

    const { users, ...details } = company;
    const currentPackage = await this.companyPackages.getCurrent(id);
    return {
      ...details,
      admins: users,
      currentPackage,
      packageState: this.packageStateOf(currentPackage),
    };
  }

  async findPackageHistory(id: string, query: PaginationQueryDto) {
    await this.assertExists(id);
    return this.companyPackages.findAll(id, query);
  }

  /**
   * Suspends or reactivates a company. Suspension applies on the users' next request:
   * the auth guard and refresh both reject users whose company isn't ACTIVE.
   */
  async updateStatus(id: string, status: CompanyStatus) {
    await this.assertExists(id);
    return this.prisma.client.company.update({
      where: { id },
      data: { status },
      select: { id: true, name: true, status: true },
    });
  }

  // ---- helpers ----

  private buildWhere({
    search,
    status,
    packageState,
  }: ListCompaniesQueryDto): Prisma.CompanyWhereInput {
    const where: Prisma.CompanyWhereInput = { status };

    if (search) {
      const contains = { contains: search, mode: 'insensitive' as const };
      where.OR = [
        { name: contains },
        {
          users: {
            some: {
              ...LIVE_ADMINS,
              OR: [
                { email: contains },
                { firstName: contains },
                { lastName: contains },
              ],
            },
          },
        },
      ];
    }

    const now = new Date();
    if (packageState === PackageState.ACTIVE) {
      where.companyPackages = {
        some: { isCurrent: true, endsAt: { gt: now } },
      };
    } else if (packageState === PackageState.EXPIRED) {
      where.companyPackages = {
        some: { isCurrent: true, endsAt: { lte: now } },
      };
    } else if (packageState === PackageState.NONE) {
      where.companyPackages = { none: {} };
    }

    return where;
  }

  private packageStateOf(current: { endsAt: Date } | null): PackageState {
    if (!current) return PackageState.NONE;
    return current.endsAt > new Date()
      ? PackageState.ACTIVE
      : PackageState.EXPIRED;
  }

  private async assertExists(id: string): Promise<void> {
    const found = await this.prisma.client.company.count({ where: { id } });
    if (!found) throw new NotFoundException('Company not found');
  }
}
