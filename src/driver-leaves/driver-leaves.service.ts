import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ActivityService } from '../activity/activity.service';
import { ChangesService } from '../changes/changes.service';
import { ActivityAction, Prisma, UserRole } from '../generated/prisma/client';
import { PrismaTx } from '../prisma/prisma-tx.type';
import { PrismaService } from '../prisma/prisma.service';
import { CreateLeaveDto } from './dto/create-leave.dto';

const LEAVE_SELECT = {
  id: true,
  startsAt: true,
  endsAt: true,
  reason: true,
} satisfies Prisma.DriverLeaveSelect;

/**
 * When a company's drivers are away. Trips a driver already has during a leave stay theirs, but are
 * listed as needing attention (see TripsService): giving them away is the admin's decision.
 */
@Injectable()
export class DriverLeavesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    private readonly changes: ChangesService,
  ) {}

  /** Running and planned ones. */
  async findAll(companyId: string, driverId: string) {
    await this.findDriver(this.prisma.client, companyId, driverId);
    return this.prisma.client.driverLeave.findMany({
      where: { driverId, endsAt: { gt: new Date() } },
      orderBy: { startsAt: 'asc' },
      select: LEAVE_SELECT,
    });
  }

  create(
    companyId: string,
    driverId: string,
    dto: CreateLeaveDto,
    actorId: string,
  ) {
    if (dto.endsAt <= dto.startsAt || dto.endsAt <= new Date()) {
      throw new BadRequestException(
        'The leave must end after it starts, and not in the past',
      );
    }
    return this.changes.run(companyId, async (tx) => {
      const targetName = await this.findDriver(tx, companyId, driverId);
      const leave = await tx.driverLeave.create({
        data: { ...dto, driverId },
        select: LEAVE_SELECT,
      });
      await this.activity.record(tx, {
        action: ActivityAction.DRIVER_LEAVE_ADDED,
        actorId,
        companyId,
        targetName,
        detail: dto.reason,
      });
      return leave;
    });
  }

  remove(companyId: string, driverId: string, id: string, actorId: string) {
    return this.changes.run(companyId, async (tx) => {
      const targetName = await this.findDriver(tx, companyId, driverId);
      const { count } = await tx.driverLeave.deleteMany({
        where: { id, driverId },
      });
      if (!count) throw new NotFoundException('Leave not found');
      await this.activity.record(tx, {
        action: ActivityAction.DRIVER_LEAVE_REMOVED,
        actorId,
        companyId,
        targetName,
      });
    });
  }

  private async findDriver(
    db: Pick<PrismaTx, 'user'>,
    companyId: string,
    id: string,
  ): Promise<string> {
    const driver = await db.user.findFirst({
      where: { id, companyId, role: UserRole.DRIVER },
      select: { firstName: true, lastName: true },
    });
    if (!driver) throw new NotFoundException('Driver not found');
    return `${driver.firstName} ${driver.lastName}`;
  }
}
