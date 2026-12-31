import {
  UserRole,
  UserStatus,
  VehicleStatus,
} from '../generated/prisma/client';
import type { PrismaTx } from '../prisma/prisma-tx.type';
import { CURRENT } from '../vehicles/assignments';
import { ASSIGNED_STATUSES, UNDERWAY_STATUSES } from './trip-status';
import { tripName } from './trips.constants';

export interface Period {
  from: Date;
  to: Date;
}

/** Trips that keep their driver and vehicle busy in the period. One that runs late counts until now. */
function findBusy(
  tx: PrismaTx,
  companyId: string,
  period: Period,
  not?: string,
) {
  const isNow = period.from <= new Date();
  return tx.trip.findMany({
    where: {
      companyId,
      id: { not },
      pickupAt: { lt: period.to },
      OR: [
        {
          status: { in: [...ASSIGNED_STATUSES, ...UNDERWAY_STATUSES] },
          endsAt: { gt: period.from },
        },
        ...(isNow ? [{ status: { in: UNDERWAY_STATUSES } }] : []),
      ],
    },
    select: { number: true, driverId: true, vehicleId: true },
  });
}

/**
 * The company's drivers and vehicles, each with why it can't take a trip in the period, or null.
 * The one place that knows the availability rules: used to show them and to enforce them.
 */
export async function findAvailability(
  tx: PrismaTx,
  companyId: string,
  period: Period,
  tripId?: string,
) {
  const busy = await findBusy(tx, companyId, period, tripId);
  const drivers = await tx.user.findMany({
    where: { companyId, role: UserRole.DRIVER },
    orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    select: {
      id: true,
      firstName: true,
      lastName: true,
      status: true,
      leaves: {
        where: { startsAt: { lt: period.to }, endsAt: { gt: period.from } },
        select: { id: true },
      },
      vehicleAssignments: { where: CURRENT, select: { vehicleId: true } },
    },
  });
  const vehicles = await tx.vehicle.findMany({
    where: { companyId },
    orderBy: { plateNumber: 'asc' },
    select: {
      id: true,
      plateNumber: true,
      make: true,
      model: true,
      status: true,
      _count: { select: { issues: { where: { resolvedAt: null } } } },
    },
  });
  const onTrip = (key: 'driverId' | 'vehicleId', id: string) => {
    const trip = busy.find((other) => other[key] === id);
    return trip ? `On trip ${tripName(trip)}` : null;
  };

  return {
    drivers: drivers.map(
      ({ status, leaves, vehicleAssignments, ...driver }) => ({
        ...driver,
        /** What they normally drive: the one to suggest. */
        vehicleId: vehicleAssignments[0]?.vehicleId ?? null,
        unavailable:
          status !== UserStatus.ACTIVE
            ? 'Inactive'
            : leaves.length
              ? 'On leave'
              : onTrip('driverId', driver.id),
      }),
    ),
    vehicles: vehicles.map(({ status, _count, ...vehicle }) => ({
      ...vehicle,
      /** Doesn't stop an assignment, but whoever assigns should know. */
      openIssues: _count.issues,
      unavailable:
        status === VehicleStatus.IN_MAINTENANCE
          ? 'In maintenance'
          : status === VehicleStatus.INACTIVE
            ? 'Inactive'
            : onTrip('vehicleId', vehicle.id),
    })),
  };
}
