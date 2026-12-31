import { ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaTx } from '../prisma/prisma-tx.type';
import { UNDERWAY_STATUSES } from '../trips/trip-status';
import { VEHICLE_ERRORS } from './vehicles.constants';

/** The assignment that is running now; ended ones are kept as history. */
export const CURRENT = {
  endedAt: null,
} satisfies Prisma.VehicleAssignmentWhereInput;

/** A driver and vehicle on the road belong together until the trip is over. */
export async function assertNotOnTrip(
  tx: PrismaTx,
  where: Prisma.TripWhereInput,
): Promise<void> {
  const trip = await tx.trip.findFirst({
    where: { ...where, status: { in: UNDERWAY_STATUSES } },
    select: {
      vehicle: { select: { plateNumber: true } },
      driver: { select: { firstName: true, lastName: true } },
    },
  });
  if (trip) {
    throw new ConflictException(
      `${trip.driver!.firstName} ${trip.driver!.lastName} and ${trip.vehicle!.plateNumber} are ${VEHICLE_ERRORS.ON_TRIP}`,
    );
  }
}

/** Ends the running assignments that match. Call it when a driver or vehicle is taken out of use. */
export async function endAssignments(
  tx: PrismaTx,
  where: Prisma.VehicleAssignmentWhereInput,
): Promise<void> {
  await tx.vehicleAssignment.updateMany({
    where: { ...where, ...CURRENT },
    data: { endedAt: new Date() },
  });
}
