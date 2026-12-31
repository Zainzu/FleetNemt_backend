import type { Prisma } from '../generated/prisma/client';
import type { PrismaTx } from '../prisma/prisma-tx.type';

/** Adds a line to the trip's history. Every change of a trip must. */
export async function addTripEvent(
  tx: PrismaTx,
  event: Omit<Prisma.TripEventUncheckedCreateInput, 'id' | 'createdAt'>,
): Promise<void> {
  await tx.tripEvent.create({ data: event });
}

/** Closes the running TripAssignment. The trip itself still has to be updated. */
export async function endTripAssignment(
  tx: PrismaTx,
  tripId: string,
): Promise<void> {
  await tx.tripAssignment.updateMany({
    where: { tripId, endedAt: null },
    data: { endedAt: new Date() },
  });
}
