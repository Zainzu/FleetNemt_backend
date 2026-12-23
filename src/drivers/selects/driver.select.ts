import { Prisma } from '../../generated/prisma/client';
import { CURRENT } from '../../vehicles/assignments';

/** What a company admin sees about a driver (never passwordHash). */
export const DRIVER_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  status: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  vehicleAssignments: {
    where: CURRENT,
    select: {
      vehicle: {
        select: { id: true, plateNumber: true, make: true, model: true },
      },
    },
  },
} satisfies Prisma.UserSelect;

type DriverRow = Prisma.UserGetPayload<{ select: typeof DRIVER_SELECT }>;

/** The driver with the vehicle they drive now, or null. */
export const toDriver = <T extends DriverRow>({
  vehicleAssignments,
  ...driver
}: T) => ({ ...driver, vehicle: vehicleAssignments[0]?.vehicle ?? null });
