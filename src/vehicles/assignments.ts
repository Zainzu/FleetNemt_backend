import { Prisma } from '../generated/prisma/client';
import { PrismaTx } from '../prisma/prisma-tx.type';

/** The assignment that is running now; ended ones are kept as history. */
export const CURRENT = {
  endedAt: null,
} satisfies Prisma.VehicleAssignmentWhereInput;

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
