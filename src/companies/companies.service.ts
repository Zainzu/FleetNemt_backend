import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ActivityService } from '../activity/activity.service';
import { InvitationService } from '../auth/invitation.service';
import { hashPassword } from '../auth/utils/password.util';
import { generateSecret } from '../auth/utils/refresh-token.util';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { paginate } from '../common/responses/paginated.result';
import { CompanyPackagesService } from '../company-packages/company-packages.service';
import {
  PACKAGE_STATE_SELECT,
  packageStateOf,
  packageStateWhere,
} from '../company-packages/package-state';
import { PackageState } from '../company-packages/types/package-state';
import {
  ActivityAction,
  CompanyStatus,
  Prisma,
  UserRole,
  UserStatus,
  VerificationPurpose,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { COMPANY_ERRORS, STATUS_TRANSITIONS } from './companies.constants';
import { CreateCompanyDto } from './dto/create-company.dto';
import { ListCompaniesQueryDto } from './dto/list-companies-query.dto';
import { UpdateCompanyDto } from './dto/update-company.dto';
import { UpdateCompanyStatusDto } from './dto/update-company-status.dto';

/** Company admins that aren't soft-deleted (relation includes skip the soft-delete filter). */
const LIVE_ADMINS = {
  role: UserRole.COMPANY_ADMIN,
  deletedAt: null,
} satisfies Prisma.UserWhereInput;

/** Counts drivers that use a package seat: the same rule as the seat limit in DriversService. */
const ACTIVE_DRIVER_COUNT = {
  select: {
    users: {
      where: {
        role: UserRole.DRIVER,
        status: UserStatus.ACTIVE,
        deletedAt: null,
      },
    },
  },
} satisfies Prisma.CompanyCountOutputTypeDefaultArgs;

/** Newest invitation: still unused = the admin hasn't accepted it (it may have expired). */
const LATEST_INVITATION = {
  where: { purpose: VerificationPurpose.ACCOUNT_INVITATION },
  orderBy: { createdAt: 'desc' },
  take: 1,
  select: { usedAt: true },
} satisfies Prisma.User$verificationCodesArgs;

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
  verificationCodes: LATEST_INVITATION,
} satisfies Prisma.UserSelect;

const CURRENT_PACKAGE_SELECT = {
  packageName: true,
  maxDrivers: true,
  startsAt: true,
  ...PACKAGE_STATE_SELECT,
} satisfies Prisma.CompanyPackageSelect;

/** Super admin view of companies. */
const STATUS_ACTIVITY: Record<CompanyStatus, ActivityAction> = {
  ACTIVE: ActivityAction.COMPANY_REACTIVATED,
  SUSPENDED: ActivityAction.COMPANY_SUSPENDED,
  DEACTIVATED: ActivityAction.COMPANY_DEACTIVATED,
};

@Injectable()
export class CompaniesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly companyPackages: CompanyPackagesService,
    private readonly invitations: InvitationService,
    private readonly activity: ActivityService,
  ) {}

  /** The admin gets an unusable random password until they accept the invitation. */
  async create(dto: CreateCompanyDto, actorId: string) {
    const passwordHash = await hashPassword(generateSecret());
    const admin = await this.prisma.client
      .$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            firstName: dto.adminFirstName,
            lastName: dto.adminLastName,
            email: dto.adminEmail,
            phone: dto.adminPhone || null,
            passwordHash,
            role: UserRole.COMPANY_ADMIN,
            company: { create: { name: dto.name, address: dto.address } },
          },
          select: {
            id: true,
            email: true,
            firstName: true,
            company: { select: { id: true, name: true } },
          },
        });
        await this.activity.record(tx, {
          action: ActivityAction.COMPANY_ADDED,
          actorId,
          companyId: created.company!.id,
          targetName: created.company!.name,
        });
        return created;
      })
      .catch((error: unknown) => {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          throw new ConflictException(COMPANY_ERRORS.EMAIL_TAKEN);
        }
        throw error;
      });

    const company = admin.company!; // created in the same statement
    const invitationEmailSent = await this.invitations.send(
      admin,
      company.name,
    );
    return { ...company, adminEmail: admin.email, invitationEmailSent };
  }

  async resendInvitation(id: string) {
    const company = await this.prisma.client.company.findUnique({
      where: { id },
      select: {
        name: true,
        users: {
          where: LIVE_ADMINS,
          orderBy: { createdAt: 'asc' },
          select: ADMIN_SELECT,
        },
      },
    });
    if (!company) throw new NotFoundException(COMPANY_ERRORS.NOT_FOUND);

    const admin = company.users.find((user) => this.isInvitationPending(user));
    if (!admin) {
      throw new ConflictException(COMPANY_ERRORS.NO_PENDING_INVITATION);
    }
    return {
      adminEmail: admin.email,
      invitationEmailSent: await this.invitations.send(admin, company.name),
    };
  }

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
          address: true,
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
          _count: ACTIVE_DRIVER_COUNT,
        },
      }),
      this.prisma.client.company.count({ where }),
    ]);

    const items = companies.map(
      ({ users, companyPackages, _count, ...company }) => {
        const current = companyPackages[0] ?? null;
        return {
          ...company,
          admin: users[0] ?? null,
          currentPackage: current,
          packageState: packageStateOf(current),
          activeDrivers: _count.users,
        };
      },
    );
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
        _count: ACTIVE_DRIVER_COUNT,
      },
    });
    if (!company) throw new NotFoundException(COMPANY_ERRORS.NOT_FOUND);

    const { users, _count, ...details } = company;
    const currentPackage = await this.companyPackages.getCurrent(id);
    return {
      ...details,
      admins: users.map(({ verificationCodes, ...admin }) => ({
        ...admin,
        invitationPending: this.isInvitationPending({ verificationCodes }),
      })),
      currentPackage,
      packageState: packageStateOf(currentPackage),
      activeDrivers: _count.users,
    };
  }

  async findPackageHistory(id: string, query: PaginationQueryDto) {
    await this.assertExists(id);
    return this.companyPackages.findAll(id, query);
  }

  async findSubscriptionHistory(id: string, query: PaginationQueryDto) {
    await this.assertExists(id);
    return this.companyPackages.findChanges(id, query);
  }

  async findStatusHistory(id: string, { page, limit }: PaginationQueryDto) {
    await this.assertExists(id);
    const where = { companyId: id };
    const [items, total] = await Promise.all([
      this.prisma.client.companyStatusChange.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          fromStatus: true,
          toStatus: true,
          reason: true,
          createdAt: true,
          changedBy: { select: { id: true, firstName: true, lastName: true } },
        },
      }),
      this.prisma.client.companyStatusChange.count({ where }),
    ]);
    return paginate(items, total, { page, limit });
  }

  async update(id: string, dto: UpdateCompanyDto, actorId: string) {
    if (dto.name === undefined && dto.address === undefined) {
      throw new BadRequestException(COMPANY_ERRORS.NOTHING_TO_UPDATE);
    }
    await this.assertExists(id);
    return this.prisma.client.$transaction(async (tx) => {
      const company = await tx.company.update({
        where: { id },
        data: { name: dto.name, address: dto.address },
        select: { id: true, name: true, address: true, updatedAt: true },
      });
      await this.activity.record(tx, {
        action: ActivityAction.COMPANY_EDITED,
        actorId,
        companyId: id,
        targetName: company.name,
      });
      return company;
    });
  }

  /**
   * Changes the status and records who did it and why, in one transaction. A block applies on
   * the users' next request: the auth guard and refresh reject users whose company isn't ACTIVE.
   */
  updateStatus(
    id: string,
    { status, reason }: UpdateCompanyStatusDto,
    changedById: string,
  ) {
    const select = { id: true, name: true, status: true } as const;

    return this.prisma.client.$transaction(async (tx) => {
      // Lock the row, so two changes at once can't both record the same old status.
      await tx.$executeRaw`SELECT 1 FROM companies WHERE id = ${id}::uuid FOR UPDATE`;
      const current = await tx.company.findUnique({ where: { id }, select });
      if (!current) throw new NotFoundException(COMPANY_ERRORS.NOT_FOUND);
      if (current.status === status) return current; // nothing changed, nothing to record

      if (!STATUS_TRANSITIONS[current.status].includes(status)) {
        throw new ConflictException(
          COMPANY_ERRORS.invalidTransition(current.status, status),
        );
      }
      await tx.companyStatusChange.create({
        data: {
          companyId: id,
          fromStatus: current.status,
          toStatus: status,
          reason: reason || null,
          changedById,
        },
      });
      await this.activity.record(tx, {
        action: STATUS_ACTIVITY[status],
        actorId: changedById,
        companyId: id,
        targetName: current.name,
      });
      return tx.company.update({ where: { id }, data: { status }, select });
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

    if (packageState === PackageState.NONE) {
      where.companyPackages = { none: {} };
    } else if (packageState) {
      where.companyPackages = { some: packageStateWhere(packageState) };
    }

    return where;
  }

  private async assertExists(id: string): Promise<void> {
    const found = await this.prisma.client.company.count({ where: { id } });
    if (!found) throw new NotFoundException(COMPANY_ERRORS.NOT_FOUND);
  }

  private isInvitationPending(admin: {
    verificationCodes: { usedAt: Date | null }[];
  }): boolean {
    const latest = admin.verificationCodes[0];
    return !!latest && !latest.usedAt;
  }
}
