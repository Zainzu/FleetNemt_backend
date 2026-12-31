import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ActivityService } from '../activity/activity.service';
import { ChangesService } from '../changes/changes.service';
import {
  ActivityAction,
  TripEventType,
  TripStatus,
  VehicleStatus,
} from '../generated/prisma/client';
import { PrismaTx } from '../prisma/prisma-tx.type';
import { PrismaService } from '../prisma/prisma.service';
import { AssignTripDto } from './dto/assign-trip.dto';
import { AvailabilityQueryDto } from './dto/availability-query.dto';
import {
  InspectionDecision,
  ReviewInspectionDto,
} from './dto/review-inspection.dto';
import { ADMIN_TRIP_SELECT } from './selects/trip.select';
import { findAvailability, Period } from './trip-availability';
import { addTripEvent, endTripAssignment } from './trip-history';
import { tripMessages } from './trip-messages';
import { UPCOMING_STATUSES } from './trip-status';
import { TRIP_ERROR_CODES, TRIP_ERRORS, tripName } from './trips.constants';

/** Who drives a trip in which vehicle, and what happens when the inspection says no. */
@Injectable()
export class TripAssignmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    private readonly changes: ChangesService,
  ) {}

  /** Every driver and vehicle, with why they can't take a trip in this period. */
  availability(companyId: string, { from, to, tripId }: AvailabilityQueryDto) {
    if (to <= from) throw new BadRequestException('to must be after from');
    return this.prisma.client.$transaction((tx) =>
      findAvailability(tx, companyId, { from, to }, tripId),
    );
  }

  /**
   * Gives the trip a driver and a vehicle, or other ones. A new pair always has to be inspected,
   * also when only the driver changed: whoever drives signs for the vehicle.
   */
  assign(companyId: string, id: string, pair: AssignTripDto, actorId: string) {
    return this.changes.run(companyId, async (tx, notify) => {
      const before = await this.findUpcoming(tx, companyId, id);
      const same =
        before.driver?.id === pair.driverId &&
        before.vehicle?.id === pair.vehicleId;
      if (same) return { ...before, problem: null };

      await this.assertAvailable(
        tx,
        companyId,
        { from: before.pickupAt, to: before.endsAt },
        pair,
        id,
      );
      await endTripAssignment(tx, id);
      await tx.tripAssignment.create({ data: { tripId: id, ...pair } });
      const trip = await tx.trip.update({
        where: { id },
        data: { ...pair, status: TripStatus.ASSIGNED },
        select: ADMIN_TRIP_SELECT,
      });

      const { driver, vehicle } = trip;
      const to = `To ${driver!.firstName} ${driver!.lastName} in ${vehicle!.plateNumber}`;
      const was =
        before.driver &&
        `before: ${before.driver.firstName} ${before.driver.lastName} in ${before.vehicle!.plateNumber}`;
      const detail = [to, was].filter(Boolean).join(', ');
      await addTripEvent(tx, {
        tripId: id,
        type: TripEventType.ASSIGNED,
        status: trip.status,
        detail,
        actorId,
      });
      await this.activity.record(tx, {
        action: ActivityAction.TRIP_ASSIGNED,
        actorId,
        companyId,
        targetName: tripName(trip),
        detail,
      });

      if (before.driver && before.driver.id !== pair.driverId) {
        await notify.user(before.driver.id, tripMessages.unassigned(before));
        await notify.user(pair.driverId, tripMessages.assigned(trip));
      } else {
        await notify.user(
          pair.driverId,
          before.driver
            ? tripMessages.updated(trip) // the same driver, another vehicle
            : tripMessages.assigned(trip),
        );
      }
      return { ...trip, problem: null };
    });
  }

  /** Takes the driver and vehicle off, with nobody else yet. */
  unassign(companyId: string, id: string, actorId: string) {
    return this.changes.run(companyId, async (tx, notify) => {
      const before = await this.findUpcoming(tx, companyId, id);
      if (!before.driver) throw new ConflictException(TRIP_ERRORS.NOT_ASSIGNED);

      await endTripAssignment(tx, id);
      const trip = await tx.trip.update({
        where: { id },
        data: { driverId: null, vehicleId: null, status: TripStatus.PENDING },
        select: ADMIN_TRIP_SELECT,
      });
      const detail = `From ${before.driver.firstName} ${before.driver.lastName} in ${before.vehicle!.plateNumber}`;
      await addTripEvent(tx, {
        tripId: id,
        type: TripEventType.UNASSIGNED,
        status: trip.status,
        detail,
        actorId,
      });
      await this.activity.record(tx, {
        action: ActivityAction.TRIP_UNASSIGNED,
        actorId,
        companyId,
        targetName: tripName(trip),
        detail,
      });
      await notify.user(before.driver.id, tripMessages.unassigned(before));
      return { ...trip, problem: null };
    });
  }

  /** After a failed inspection: approve the vehicle as it is, or have it inspected again. */
  review(
    companyId: string,
    id: string,
    { decision, note }: ReviewInspectionDto,
    actorId: string,
  ) {
    return this.changes.run(companyId, async (tx, notify) => {
      const before = await this.findUpcoming(tx, companyId, id);
      if (before.status !== TripStatus.INSPECTION_FAILED) {
        throw new ConflictException(TRIP_ERRORS.NOTHING_TO_REVIEW);
      }
      if (before.vehicle!.status !== VehicleStatus.ACTIVE) {
        throw new ConflictException(TRIP_ERRORS.VEHICLE_OUT_OF_USE);
      }

      const approved = decision === InspectionDecision.APPROVE;
      const trip = await tx.trip.update({
        where: { id },
        data: {
          status: approved
            ? TripStatus.READY_TO_START
            : TripStatus.INSPECTION_REQUIRED,
        },
        select: ADMIN_TRIP_SELECT,
      });
      await addTripEvent(tx, {
        tripId: id,
        type: approved
          ? TripEventType.INSPECTION_APPROVED
          : TripEventType.REINSPECTION_REQUESTED,
        status: trip.status,
        detail: note,
        actorId,
      });
      await this.activity.record(tx, {
        action: ActivityAction.TRIP_INSPECTION_REVIEWED,
        actorId,
        companyId,
        targetName: tripName(trip),
        detail: [approved ? 'Vehicle approved' : 'New inspection asked', note]
          .filter(Boolean)
          .join('. '),
      });
      await notify.user(
        trip.driver!.id,
        approved
          ? tripMessages.ready(trip, note)
          : tripMessages.reinspect(trip, note),
      );
      return { ...trip, problem: null };
    });
  }

  /** Throws unless both exist, are in use and are free in the period. */
  async assertAvailable(
    tx: PrismaTx,
    companyId: string,
    period: Period,
    { driverId, vehicleId }: AssignTripDto,
    tripId: string,
  ): Promise<void> {
    const { drivers, vehicles } = await findAvailability(
      tx,
      companyId,
      period,
      tripId,
    );
    const driver = drivers.find(({ id }) => id === driverId);
    if (!driver) throw new NotFoundException(TRIP_ERRORS.DRIVER_NOT_FOUND);
    const vehicle = vehicles.find(({ id }) => id === vehicleId);
    if (!vehicle) throw new NotFoundException(TRIP_ERRORS.VEHICLE_NOT_FOUND);

    const reasons = [
      driver.unavailable &&
        `${driver.firstName} ${driver.lastName} is not available: ${driver.unavailable}.`,
      vehicle.unavailable &&
        `${vehicle.plateNumber} is not available: ${vehicle.unavailable}.`,
    ].filter(Boolean);
    if (reasons.length) {
      throw new ConflictException({
        message: reasons.join(' '),
        errorCode: TRIP_ERROR_CODES.NOT_AVAILABLE,
      });
    }
  }

  private async findUpcoming(tx: PrismaTx, companyId: string, id: string) {
    const trip = await tx.trip.findFirst({
      where: { id, companyId },
      select: ADMIN_TRIP_SELECT,
    });
    if (!trip) throw new NotFoundException(TRIP_ERRORS.NOT_FOUND);
    if (!UPCOMING_STATUSES.includes(trip.status)) {
      throw new ConflictException(TRIP_ERRORS.ALREADY_STARTED);
    }
    return trip;
  }
}
