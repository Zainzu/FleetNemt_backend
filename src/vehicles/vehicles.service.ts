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
  Prisma,
  UserRole,
  UserStatus,
  VehicleStatus,
} from '../generated/prisma/client';
import { lockCompany } from '../prisma/lock-company';
import { PrismaTx } from '../prisma/prisma-tx.type';
import { PrismaService } from '../prisma/prisma.service';
import { assertNotOnTrip, CURRENT, endAssignments } from './assignments';
import { AssignDriverDto } from './dto/assign-driver.dto';
import {
  ListVehiclesQueryDto,
  VehicleAvailability,
} from './dto/list-vehicles-query.dto';
import { SaveVehicleDto } from './dto/save-vehicle.dto';
import { toVehicle, VEHICLE_SELECT } from './selects/vehicle.select';
import {
  VEHICLE_ERROR_CODES,
  VEHICLE_ERRORS,
  VEHICLE_STATUS_ACTIVITY,
} from './vehicles.constants';

const AVAILABILITY: Record<VehicleAvailability, Prisma.VehicleWhereInput> = {
  AVAILABLE: { status: VehicleStatus.ACTIVE, assignments: { none: CURRENT } },
  ASSIGNED: { status: VehicleStatus.ACTIVE, assignments: { some: CURRENT } },
  IN_MAINTENANCE: { status: VehicleStatus.IN_MAINTENANCE },
  INACTIVE: { status: VehicleStatus.INACTIVE },
};

const nameOf = (person: { firstName: string; lastName: string }) =>
  `${person.firstName} ${person.lastName}`;

/**
 * Vehicles of ONE company, like DriversService: every method takes the caller's companyId
 * and every query is scoped to it.
 */
@Injectable()
export class VehiclesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
  ) {}

  async create(companyId: string, dto: SaveVehicleDto, actorId: string) {
    return this.refuseTakenPlate(
      this.prisma.client.$transaction(async (tx) => {
        const vehicle = await tx.vehicle.create({
          data: { ...dto, companyId },
          select: VEHICLE_SELECT,
        });
        await this.activity.record(tx, {
          action: ActivityAction.VEHICLE_ADDED,
          actorId,
          companyId,
          targetName: vehicle.plateNumber,
        });
        return toVehicle(vehicle);
      }),
    );
  }

  async findAll(
    companyId: string,
    { page, limit, search, status, availability }: ListVehiclesQueryDto,
  ) {
    const where: Prisma.VehicleWhereInput = {
      companyId,
      status,
      AND: availability && AVAILABILITY[availability],
    };
    if (search) {
      const contains = { contains: search, mode: 'insensitive' as const };
      where.OR = [
        { plateNumber: contains },
        { make: contains },
        { model: contains },
        {
          assignments: {
            some: {
              ...CURRENT,
              driver: { OR: [{ firstName: contains }, { lastName: contains }] },
            },
          },
        },
      ];
    }
    const [vehicles, total] = await Promise.all([
      this.prisma.client.vehicle.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: VEHICLE_SELECT,
      }),
      this.prisma.client.vehicle.count({ where }),
    ]);
    return paginate(vehicles.map(toVehicle), total, { page, limit });
  }

  async findOne(companyId: string, id: string) {
    const vehicle = await this.prisma.client.vehicle.findFirst({
      where: { id, companyId },
      select: VEHICLE_SELECT,
    });
    if (!vehicle) throw new NotFoundException(VEHICLE_ERRORS.NOT_FOUND);
    return toVehicle(vehicle);
  }

  /** Who drove it and when, newest first. */
  async history(
    companyId: string,
    vehicleId: string,
    { page, limit }: PaginationQueryDto,
  ) {
    const where = { vehicleId, vehicle: { companyId } };
    const [items, total] = await Promise.all([
      this.prisma.client.vehicleAssignment.findMany({
        where,
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          startedAt: true,
          endedAt: true,
          driver: { select: { id: true, firstName: true, lastName: true } },
        },
      }),
      this.prisma.client.vehicleAssignment.count({ where }),
    ]);
    return paginate(items, total, { page, limit });
  }

  /** Vehicles per status: of the company, or of all companies for a super admin. */
  async counts(viewer: AuthUser): Promise<Record<VehicleStatus, number>> {
    const rows = await this.prisma.client.vehicle.groupBy({
      by: ['status'],
      where:
        viewer.role === UserRole.SUPER_ADMIN
          ? {}
          : { companyId: viewer.companyId! }, // always set for a COMPANY_ADMIN (DB CHECK)
      _count: true,
    });
    const of = (status: VehicleStatus) =>
      rows.find((row) => row.status === status)?._count ?? 0;
    return {
      ACTIVE: of(VehicleStatus.ACTIVE),
      IN_MAINTENANCE: of(VehicleStatus.IN_MAINTENANCE),
      INACTIVE: of(VehicleStatus.INACTIVE),
    };
  }

  async update(
    companyId: string,
    id: string,
    dto: SaveVehicleDto,
    actorId: string,
  ) {
    return this.refuseTakenPlate(
      this.prisma.client.$transaction(async (tx) => {
        await this.findForChange(tx, companyId, id);
        const vehicle = await tx.vehicle.update({
          where: { id, companyId },
          data: dto,
          select: VEHICLE_SELECT,
        });
        await this.activity.record(tx, {
          action: ActivityAction.VEHICLE_EDITED,
          actorId,
          companyId,
          targetName: vehicle.plateNumber,
        });
        return toVehicle(vehicle);
      }),
    );
  }

  /** Deactivating takes the driver off; maintenance keeps them. */
  updateStatus(
    companyId: string,
    id: string,
    status: VehicleStatus,
    actorId: string,
  ) {
    return this.prisma.client.$transaction(async (tx) => {
      const current = await this.findForChange(tx, companyId, id);
      if (current.status === status) return current; // nothing changed, nothing to record

      if (status === VehicleStatus.INACTIVE) {
        await assertNotOnTrip(tx, { vehicleId: id });
      }
      const freed = status === VehicleStatus.INACTIVE ? current.driver : null;
      if (freed) await endAssignments(tx, { vehicleId: id });
      await this.activity.record(tx, {
        action: VEHICLE_STATUS_ACTIVITY[status],
        actorId,
        companyId,
        targetName: current.plateNumber,
        detail: freed && `${nameOf(freed)} unassigned`,
      });
      return toVehicle(
        await tx.vehicle.update({
          where: { id, companyId },
          data: { status },
          select: VEHICLE_SELECT,
        }),
      );
    });
  }

  /**
   * Gives the vehicle a driver, or takes the driver off (driverId null). One driver per vehicle
   * and one vehicle per driver: if either is taken it is refused, unless `replace` is set.
   */
  assignDriver(
    companyId: string,
    id: string,
    { driverId, replace }: AssignDriverDto,
    actorId: string,
  ) {
    return this.prisma.client.$transaction(async (tx) => {
      const vehicle = await this.findForChange(tx, companyId, id);
      const { driver: current, plateNumber } = vehicle;
      if ((current?.id ?? null) === driverId) return vehicle; // already so

      await assertNotOnTrip(tx, {
        OR: [{ vehicleId: id }, ...(driverId ? [{ driverId }] : [])],
      });
      if (driverId === null) {
        await endAssignments(tx, { vehicleId: id });
        await this.activity.record(tx, {
          action: ActivityAction.VEHICLE_UNASSIGNED,
          actorId,
          companyId,
          targetName: plateNumber,
          detail: `From ${nameOf(current)}`, // not null, or it would have returned above
        });
        return { ...vehicle, driver: null };
      }

      if (vehicle.status !== VehicleStatus.ACTIVE) {
        throw new ConflictException(VEHICLE_ERRORS.VEHICLE_NOT_ACTIVE);
      }
      const { otherPlate, ...driver } = await this.findActiveDriver(
        tx,
        companyId,
        driverId,
      );
      if ((current || otherPlate) && !replace) {
        const taken = [
          current && `${plateNumber} is assigned to ${nameOf(current)}.`,
          otherPlate && `${nameOf(driver)} is assigned to ${otherPlate}.`,
        ];
        throw new ConflictException({
          message: taken.filter(Boolean).join(' '),
          errorCode: VEHICLE_ERROR_CODES.ALREADY_ASSIGNED,
        });
      }

      await endAssignments(tx, { OR: [{ vehicleId: id }, { driverId }] });
      await tx.vehicleAssignment.create({ data: { vehicleId: id, driverId } });
      const changes = [
        `To ${nameOf(driver)}`,
        current && `before: ${nameOf(current)}`,
        otherPlate && `their vehicle before: ${otherPlate}`,
      ];
      await this.activity.record(tx, {
        action: ActivityAction.VEHICLE_ASSIGNED,
        actorId,
        companyId,
        targetName: plateNumber,
        detail: changes.filter(Boolean).join(', '),
      });
      return { ...vehicle, driver };
    });
  }

  // ---- helpers ----

  /** The company's vehicle, locked together with its drivers until the transaction ends. */
  private async findForChange(tx: PrismaTx, companyId: string, id: string) {
    await lockCompany(tx, companyId);
    const vehicle = await tx.vehicle.findFirst({
      where: { id, companyId },
      select: VEHICLE_SELECT,
    });
    if (!vehicle) throw new NotFoundException(VEHICLE_ERRORS.NOT_FOUND);
    return toVehicle(vehicle);
  }

  private async findActiveDriver(tx: PrismaTx, companyId: string, id: string) {
    const driver = await tx.user.findFirst({
      where: { id, companyId, role: UserRole.DRIVER },
      select: {
        firstName: true,
        lastName: true,
        status: true,
        vehicleAssignments: {
          where: CURRENT,
          select: { vehicle: { select: { plateNumber: true } } },
        },
      },
    });
    if (!driver) throw new NotFoundException(VEHICLE_ERRORS.DRIVER_NOT_FOUND);
    if (driver.status !== UserStatus.ACTIVE) {
      throw new ConflictException(VEHICLE_ERRORS.DRIVER_NOT_ACTIVE);
    }
    return {
      id,
      firstName: driver.firstName,
      lastName: driver.lastName,
      otherPlate: driver.vehicleAssignments[0]?.vehicle.plateNumber,
    };
  }

  /** P2002 = unique index violated: when saving a vehicle that can only be the plate. */
  private async refuseTakenPlate<T>(saving: Promise<T>): Promise<T> {
    try {
      return await saving;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(VEHICLE_ERRORS.PLATE_TAKEN);
      }
      throw error;
    }
  }
}
