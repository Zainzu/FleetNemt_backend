import { Prisma } from '../../generated/prisma/client';
import { CURRENT } from '../../vehicles/assignments';

export const DRIVER_PROFILE_SELECT = {
  phone: true,
  driverProfile: { omit: { userId: true, createdAt: true, updatedAt: true } },
  vehicleAssignments: {
    where: CURRENT,
    select: {
      startedAt: true,
      vehicle: {
        select: {
          id: true,
          plateNumber: true,
          make: true,
          model: true,
          year: true,
          status: true,
        },
      },
    },
  },
} satisfies Prisma.UserSelect;

type Row = Prisma.UserGetPayload<{ select: typeof DRIVER_PROFILE_SELECT }>;

/** Dates without a time, so no time zone can move them a day. */
const toDay = (date?: Date | null) => date?.toISOString().slice(0, 10) ?? null;

/** Flat, with null for everything the driver hasn't filled in yet. */
export function toDriverProfile({
  phone,
  driverProfile: p,
  vehicleAssignments: [assignment],
}: Row) {
  return {
    phone,
    dateOfBirth: toDay(p?.dateOfBirth),
    address: p?.address ?? null,
    emergencyName: p?.emergencyName ?? null,
    emergencyPhone: p?.emergencyPhone ?? null,
    emergencyRelation: p?.emergencyRelation ?? null,
    licenceNumber: p?.licenceNumber ?? null,
    licenceExpiresOn: toDay(p?.licenceExpiresOn),
    photoId: p?.photoId ?? null,
    vehicle: assignment
      ? { ...assignment.vehicle, assignedAt: assignment.startedAt }
      : null,
  };
}
