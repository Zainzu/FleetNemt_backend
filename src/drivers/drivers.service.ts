import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { SessionService } from '../auth/session.service';
import { hashPassword } from '../auth/utils/password.util';
import { paginate } from '../common/responses/paginated.result';
import { Prisma, UserRole, UserStatus } from '../generated/prisma/client';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { packageStateWhere } from '../company-packages/package-state';
import { PackageState } from '../company-packages/types/package-state';
import { PrismaTx } from '../prisma/prisma-tx.type';
import { DRIVER_ERROR_CODES, DRIVER_ERRORS } from './drivers.constants';
import { CreateDriverDto } from './dto/create-driver.dto';
import { ListDriversQueryDto } from './dto/list-drivers-query.dto';
import { UpdateDriverDto } from './dto/update-driver.dto';
import { DRIVER_SELECT } from './selects/driver.select';
import { generateTempPassword } from './utils/temp-password.util';

/**
 * Drivers of ONE company. Every method takes the caller's companyId (from req.user)
 * and every query is scoped to it, so a company can only see and change its own drivers.
 */
@Injectable()
export class DriversService {
  private readonly logger = new Logger(DriversService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly sessions: SessionService,
  ) {}

  /** Creates an active, already-verified driver and emails them a temporary password. */
  async create(companyId: string, dto: CreateDriverDto) {
    const tempPassword = generateTempPassword();
    const passwordHash = await hashPassword(tempPassword);

    const { company, ...driver } = await this.insertDriver(
      companyId,
      dto,
      passwordHash,
    );
    const welcomeEmailSent = await this.mail
      .sendDriverWelcome(
        driver.email,
        driver.firstName,
        company?.name ?? '',
        tempPassword,
      )
      .then(() => true)
      .catch((error: unknown) => {
        this.logger.error(`Welcome email to ${driver.email} failed`, error);
        return false;
      });

    return { ...driver, welcomeEmailSent };
  }

  async findAll(
    companyId: string,
    { page, limit, search, status }: ListDriversQueryDto,
  ) {
    const where: Prisma.UserWhereInput = {
      companyId,
      role: UserRole.DRIVER,
      status,
    };
    if (search) {
      const contains = { contains: search, mode: 'insensitive' as const };
      where.OR = [
        { firstName: contains },
        { lastName: contains },
        { email: contains },
        { phone: contains },
      ];
    }

    const [items, total] = await Promise.all([
      this.prisma.client.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        select: DRIVER_SELECT,
      }),
      this.prisma.client.user.count({ where }),
    ]);
    return paginate(items, total, { page, limit });
  }

  async findOne(companyId: string, id: string) {
    const driver = await this.prisma.client.user.findFirst({
      where: { id, companyId, role: UserRole.DRIVER },
      select: DRIVER_SELECT,
    });
    if (!driver) throw new NotFoundException(DRIVER_ERRORS.NOT_FOUND);
    return driver;
  }

  async update(companyId: string, id: string, dto: UpdateDriverDto) {
    try {
      return await this.prisma.client.user.update({
        where: { id, companyId, role: UserRole.DRIVER }, // only this company's driver
        data: dto,
        select: DRIVER_SELECT,
      });
    } catch (error) {
      // P2025: no matching row (unknown id, other company's driver, or not a driver)
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException(DRIVER_ERRORS.NOT_FOUND);
      }
      throw error;
    }
  }

  /**
   * Activates or deactivates a driver. Activating needs a free seat in the package.
   * Deactivating ends the driver's sessions, so a reactivated driver has to log in again.
   */
  async updateStatus(companyId: string, id: string, status: UserStatus) {
    const driver = await this.prisma.client.$transaction(async (tx) => {
      const current = await tx.user.findFirst({
        where: { id, companyId, role: UserRole.DRIVER },
        select: { status: true },
      });
      if (!current) throw new NotFoundException(DRIVER_ERRORS.NOT_FOUND);

      if (
        status === UserStatus.ACTIVE &&
        current.status !== UserStatus.ACTIVE
      ) {
        await this.assertSeatAvailable(tx, companyId);
      }
      return tx.user.update({
        where: { id, companyId, role: UserRole.DRIVER },
        data: { status },
        select: DRIVER_SELECT,
      });
    });

    if (status === UserStatus.BLOCKED) await this.sessions.revokeAll(id);
    return driver;
  }

  /** Inserts the driver if the company has a free seat; 409 if the email is taken. */
  private async insertDriver(
    companyId: string,
    dto: CreateDriverDto,
    passwordHash: string,
  ) {
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        await this.assertSeatAvailable(tx, companyId);
        return tx.user.create({
          data: {
            ...dto,
            role: UserRole.DRIVER,
            companyId,
            passwordHash,
            emailVerifiedAt: new Date(), // the company vouches for the address
          },
          select: { ...DRIVER_SELECT, company: { select: { name: true } } },
        });
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(DRIVER_ERRORS.EMAIL_TAKEN);
      }
      throw error;
    }
  }

  /**
   * Throws unless the company has room for one more active driver.
   * Locks the company row first, so concurrent requests are checked one at a time.
   */
  private async assertSeatAvailable(
    tx: PrismaTx,
    companyId: string,
  ): Promise<void> {
    await tx.$executeRaw`SELECT 1 FROM companies WHERE id = ${companyId}::uuid FOR UPDATE`;

    const pkg = await tx.companyPackage.findFirst({
      where: { companyId, ...packageStateWhere(PackageState.ACTIVE) },
      select: { maxDrivers: true },
    });
    if (!pkg) {
      // The guard already checked this; the package expired in between.
      throw new ForbiddenException({
        message: DRIVER_ERRORS.NO_ACTIVE_PACKAGE,
        errorCode: DRIVER_ERROR_CODES.NO_ACTIVE_PACKAGE,
      });
    }

    const activeDrivers = await tx.user.count({
      where: { companyId, role: UserRole.DRIVER, status: UserStatus.ACTIVE },
    });
    if (activeDrivers >= pkg.maxDrivers) {
      throw new ConflictException({
        message: DRIVER_ERRORS.limitReached(pkg.maxDrivers),
        errorCode: DRIVER_ERROR_CODES.DRIVER_LIMIT_REACHED,
      });
    }
  }
}
