import { BadRequestException } from '@nestjs/common';
import type { Message } from '../changes/changes.service';
import {
  NotificationType,
  TripEventType,
  TripStatus,
} from '../generated/prisma/client';
import type { PrismaTx } from '../prisma/prisma-tx.type';
import { addTripEvent } from '../trips/trip-history';
import { formatTime } from '../trips/trip-messages';
import { tripName } from '../trips/trips.constants';
import {
  INSPECTION_ERRORS,
  INSPECTION_VALID_HOURS,
} from './inspections.constants';

interface TripInspection {
  tripId: string;
  driverId: string;
  vehicleId: string;
  signedAt: Date;
}

/** An inspection can decide about these. After INSPECTION_FAILED only an admin can. */
const OPEN_TO_INSPECTION: TripStatus[] = [
  TripStatus.ASSIGNED,
  TripStatus.INSPECTION_REQUIRED,
  TripStatus.READY_TO_START, // the earlier one got too old
];

/** Theirs when they signed, not now: the trip may have changed while the phone was offline. */
export async function assertTripInspection(
  tx: PrismaTx,
  { tripId, driverId, vehicleId, signedAt }: TripInspection,
): Promise<void> {
  const assignment = await tx.tripAssignment.findFirst({
    where: {
      tripId,
      driverId,
      vehicleId,
      OR: [{ endedAt: null }, { endedAt: { gte: signedAt } }],
    },
    select: { trip: { select: { pickupAt: true, timeZone: true } } },
  });
  if (!assignment)
    throw new BadRequestException(INSPECTION_ERRORS.NOT_YOUR_TRIP);

  const { trip } = assignment;
  const opensAt = new Date(
    trip.pickupAt.getTime() - INSPECTION_VALID_HOURS * 3_600_000,
  );
  if (signedAt < opensAt) {
    throw new BadRequestException(
      `Too early. You can inspect the vehicle for this trip from ${formatTime(opensAt, trip)}`,
    );
  }
}

/**
 * Moves the trip on: ready when everything was good, else an admin has to decide. Returns what to
 * tell them. Does nothing if the trip has another driver or vehicle by now.
 */
export async function applyToTrip(
  tx: PrismaTx,
  { tripId, driverId, vehicleId }: TripInspection,
  damage: string[],
  driverName: string,
): Promise<(Message & { targetName: string }) | null> {
  const passed = damage.length === 0;
  const status = passed
    ? TripStatus.READY_TO_START
    : TripStatus.INSPECTION_FAILED;
  const [trip] = await tx.trip.updateManyAndReturn({
    where: {
      id: tripId,
      driverId,
      vehicleId,
      status: { in: OPEN_TO_INSPECTION },
    },
    data: { status },
    select: {
      id: true,
      number: true,
      vehicle: { select: { plateNumber: true } },
    },
  });
  if (!trip) return null;

  await addTripEvent(tx, {
    tripId,
    type: TripEventType.STATUS_CHANGED,
    status,
    detail: passed ? 'Inspection passed' : damage.join(', '),
    actorId: driverId,
  });
  if (passed) return null;
  return {
    type: NotificationType.INSPECTION_FAILED,
    title: `Inspection failed for ${tripName(trip)}`,
    body: `${driverName} reported on ${trip.vehicle!.plateNumber}: ${damage.join(', ')}. The trip can't start until you decide.`,
    tripId,
    vehicleId,
    targetName: tripName(trip),
  };
}
