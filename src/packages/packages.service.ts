import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ActivityService } from '../activity/activity.service';
import { paginate } from '../common/responses/paginated.result';
import {
  ActivityAction,
  Package,
  PackageStatus,
  Prisma,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePackageDto } from './dto/create-package.dto';
import { ListPackagesQueryDto } from './dto/list-packages-query.dto';
import { UpdatePackageDto } from './dto/update-package.dto';

@Injectable()
export class PackagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
  ) {}

  async create(dto: CreatePackageDto, actorId: string): Promise<Package> {
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        const pkg = await tx.package.create({ data: dto });
        await this.activity.record(tx, {
          action: ActivityAction.PACKAGE_ADDED,
          actorId,
          targetName: pkg.name,
        });
        return pkg;
      });
    } catch (error) {
      this.throwIfNameTaken(error);
    }
  }

  async findAll({ page, limit, status }: ListPackagesQueryDto) {
    const where: Prisma.PackageWhereInput = { status }; // undefined = no filter
    const [items, total] = await Promise.all([
      this.prisma.client.package.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.client.package.count({ where }),
    ]);
    return paginate(items, total, { page, limit });
  }

  /** Public list for the pricing page: active packages only, cheapest first. */
  findActive() {
    return this.prisma.client.package.findMany({
      where: { status: PackageStatus.ACTIVE },
      orderBy: { priceCents: 'asc' },
      select: {
        id: true,
        name: true,
        maxDrivers: true,
        durationDays: true,
        priceCents: true,
      },
    });
  }

  async findOne(id: string): Promise<Package> {
    const pkg = await this.prisma.client.package.findUnique({ where: { id } });
    if (!pkg) throw new NotFoundException('Package not found');
    return pkg;
  }

  async update(
    id: string,
    dto: UpdatePackageDto,
    actorId: string,
  ): Promise<Package> {
    await this.findOne(id);
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        const pkg = await tx.package.update({ where: { id }, data: dto });
        await this.activity.record(tx, {
          action: ActivityAction.PACKAGE_EDITED,
          actorId,
          targetName: pkg.name,
        });
        return pkg;
      });
    } catch (error) {
      this.throwIfNameTaken(error);
    }
  }

  async updateStatus(
    id: string,
    status: PackageStatus,
    actorId: string,
  ): Promise<Package> {
    const current = await this.findOne(id);
    if (current.status === status) return current; // nothing changed, nothing to record
    return this.prisma.client.$transaction(async (tx) => {
      const pkg = await tx.package.update({ where: { id }, data: { status } });
      await this.activity.record(tx, {
        action:
          status === PackageStatus.ACTIVE
            ? ActivityAction.PACKAGE_TURNED_ON
            : ActivityAction.PACKAGE_TURNED_OFF,
        actorId,
        targetName: pkg.name,
      });
      return pkg;
    });
  }

  /** P2002 = unique index violated: the only unique index on packages is the name. */
  private throwIfNameTaken(error: unknown): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictException('A package with this name already exists');
    }
    throw error;
  }
}
