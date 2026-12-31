import { Prisma } from '../../generated/prisma/client';
import { CURRENT } from '../assignments';

export const VEHICLE_SELECT = {
  id: true,
  plateNumber: true,
  make: true,
  model: true,
  year: true,
  vin: true,
  color: true,
  seats: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  assignments: {
    where: CURRENT,
    select: {
      driver: { select: { id: true, firstName: true, lastName: true } },
    },
  },
} satisfies Prisma.VehicleSelect;

type VehicleRow = Prisma.VehicleGetPayload<{ select: typeof VEHICLE_SELECT }>;

/** The vehicle with its current driver, or null. */
export const toVehicle = ({ assignments, ...vehicle }: VehicleRow) => ({
  ...vehicle,
  driver: assignments[0]?.driver ?? null,
});
