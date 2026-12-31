import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ActivityService } from '../activity/activity.service';
import type { AuthUser } from '../auth/types/auth-user';
import { ChangesService, Notify } from '../changes/changes.service';
import { paginate } from '../common/responses/paginated.result';
import {
  ActivityAction,
  Prisma,
  TripEventType,
  TripStatus,
  VehicleStatus,
} from '../generated/prisma/client';
import { INSPECTION_VALID_HOURS } from '../inspections/inspections.constants';
import { PrismaTx } from '../prisma/prisma-tx.type';
import { PrismaService } from '../prisma/prisma.service';
import { CURRENT, endAssignments } from '../vehicles/assignments';
import { ListDriverTripsQueryDto } from './dto/list-driver-trips-query.dto';
import { TRIP_SELECT } from './selects/trip.select';
import { addTripEvent, endTripAssignment } from './trip-history';
import { tripMessages } from './trip-messages';
import { nextStatuses, OVER_STATUSES, UNDERWAY_STATUSES } from './trip-status';
import { TRIP_ERROR_CODES, TRIP_ERRORS, tripName } from './trips.constants';

const VALID_MS = INSPECTION_VALID_HOURS * 3_600_000;

type TripRow = Prisma.TripGetPayload<{ select: typeof TRIP_SELECT }>;

/** With what the driver can do now, so the app doesn't have to know the rules. */
const toDriverTrip = (trip: TripRow) => ({
  ...trip,
  nextStatuses: nextStatuses(trip),
  /** Earlier, the inspection would be too old by the time of the trip. */
  inspectFrom: new Date(trip.pickupAt.getTime() - VALID_MS),
});

/** The driver's own trips: every query is scoped to them. */
@Injectable()
export class DriverTripsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    private readonly changes: ChangesService,
  ) {}

  async findAll(
    driverId: string,
    { show, page, limit }: ListDriverTripsQueryDto,
  ) {
    const open = show === 'open';
    const where: Prisma.TripWhereInput = {
      driverId,
      status: open ? { notIn: OVER_STATUSES } : { in: OVER_STATUSES },
    };
    const [items, total] = await Promise.all([
      this.prisma.client.trip.findMany({
        where,
        orderBy: [{ pickupAt: open ? 'asc' : 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: TRIP_SELECT,
      }),
      this.prisma.client.trip.count({ where }),
    ]);
    return paginate(items.map(toDriverTrip), total, { page, limit });
  }

  async findOne(driverId: string, id: string) {
    return toDriverTrip(await this.findOwn(this.prisma.client, driverId, id));
  }

  /** The driver opened the trip: they know about it, and the inspection is what comes next. */
  async open(driver: AuthUser, id: string) {
    const trip = await this.findOwn(this.prisma.client, driver.id, id);
    if (trip.status !== TripStatus.ASSIGNED) return toDriverTrip(trip);

    return this.changes.run(driver.companyId!, async (tx) => {
      const { count } = await tx.trip.updateMany({
        where: { id, driverId: driver.id, status: TripStatus.ASSIGNED },
        data: { status: TripStatus.INSPECTION_REQUIRED },
      });
      if (count) {
        await addTripEvent(tx, {
          tripId: id,
          type: TripEventType.STATUS_CHANGED,
          status: TripStatus.INSPECTION_REQUIRED,
          detail: 'Opened by the driver',
          actorId: driver.id,
        });
      }
      return toDriverTrip(await this.findOwn(tx, driver.id, id));
    });
  }

  /** The next step of the trip. Sending the same step twice (bad connection) changes nothing. */
  updateStatus(driver: AuthUser, id: string, status: TripStatus) {
    return this.changes.run(driver.companyId!, async (tx, notify) => {
      const before = await this.findOwn(tx, driver.id, id);
      if (before.status === status) return toDriverTrip(before);
      if (!nextStatuses(before).includes(status)) {
        throw new ConflictException(TRIP_ERRORS.WRONG_ORDER);
      }

      const starting = status === TripStatus.IN_PROGRESS;
      const completing = status === TripStatus.COMPLETED;
      if (starting) {
        await this.assertCanStart(tx, driver.id, before);
        await this.takeVehicle(tx, driver, before);
      }

      const trip = await tx.trip.update({
        where: { id },
        data: {
          status,
          ...(starting && { startedAt: new Date() }),
          ...(completing && { completedAt: new Date() }),
        },
        select: TRIP_SELECT,
      });
      if (completing) await endTripAssignment(tx, id);
      await addTripEvent(tx, {
        tripId: id,
        type: TripEventType.STATUS_CHANGED,
        status,
        detail:
          completing && before.status === TripStatus.WAITING_FOR_CUSTOMER
            ? 'Without a return journey'
            : null,
        actorId: driver.id,
      });
      if (starting || completing) {
        await this.announce(tx, notify, driver, trip, starting);
      }
      return toDriverTrip(trip);
    });
  }

  // ---- helpers ----

  private async findOwn(
    db: Pick<PrismaTx, 'trip'>,
    driverId: string,
    id: string,
  ): Promise<TripRow> {
    const trip = await db.trip.findFirst({
      where: { id, driverId },
      select: TRIP_SELECT,
    });
    if (!trip) throw new NotFoundException(TRIP_ERRORS.NOT_FOUND);
    return trip;
  }

  private async assertCanStart(tx: PrismaTx, driverId: string, trip: TripRow) {
    const vehicle = trip.vehicle!; // READY_TO_START always has one (DB CHECK)
    if (vehicle.status !== VehicleStatus.ACTIVE) {
      throw new ConflictException(TRIP_ERRORS.VEHICLE_UNAVAILABLE);
    }
    const inspection = await tx.inspection.findFirst({
      where: {
        tripId: trip.id,
        driverId,
        vehicleId: vehicle.id,
        signedAt: { gte: new Date(Date.now() - VALID_MS) },
      },
      select: { id: true },
    });
    if (!inspection) {
      throw new ConflictException({
        message: TRIP_ERRORS.INSPECTION_EXPIRED,
        errorCode: TRIP_ERROR_CODES.INSPECTION_EXPIRED,
      });
    }
    const underway = await tx.trip.findFirst({
      where: {
        status: { in: UNDERWAY_STATUSES },
        OR: [{ driverId }, { vehicleId: vehicle.id }],
      },
      select: { driverId: true },
    });
    if (underway) {
      throw new ConflictException(
        underway.driverId === driverId
          ? TRIP_ERRORS.DRIVER_ON_TRIP
          : TRIP_ERRORS.VEHICLE_ON_TRIP,
      );
    }
  }

  /** From now on this driver has the vehicle: the earlier assignments of both end. */
  private async takeVehicle(tx: PrismaTx, driver: AuthUser, trip: TripRow) {
    const { id: vehicleId, plateNumber } = trip.vehicle!;
    const has = await tx.vehicleAssignment.findFirst({
      where: { vehicleId, driverId: driver.id, ...CURRENT },
      select: { id: true },
    });
    if (has) return;
    await endAssignments(tx, { OR: [{ vehicleId }, { driverId: driver.id }] });
    await tx.vehicleAssignment.create({
      data: { vehicleId, driverId: driver.id },
    });
    await this.activity.record(tx, {
      action: ActivityAction.VEHICLE_ASSIGNED,
      actorId: driver.id,
      companyId: driver.companyId,
      targetName: plateNumber,
      detail: `Taken for trip ${tripName(trip)}`,
    });
  }

  private async announce(
    tx: PrismaTx,
    notify: Notify,
    driver: AuthUser,
    trip: TripRow,
    started: boolean,
  ) {
    const { firstName, lastName } = await tx.user.findUniqueOrThrow({
      where: { id: driver.id },
      select: { firstName: true, lastName: true },
    });
    await this.activity.record(tx, {
      action: started
        ? ActivityAction.TRIP_STARTED
        : ActivityAction.TRIP_COMPLETED,
      actorId: driver.id,
      companyId: driver.companyId,
      targetName: tripName(trip),
      detail: `For ${trip.customerName}`,
    });
    const name = `${firstName} ${lastName}`;
    await notify.admins(
      started
        ? tripMessages.started(trip, name)
        : tripMessages.completed(trip, name),
    );
  }
}
