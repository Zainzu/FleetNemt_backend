import { Prisma, UserRole } from '../../generated/prisma/client';

const VEHICLE = {
  select: {
    id: true,
    plateNumber: true,
    make: true,
    model: true,
    year: true,
    color: true,
    status: true,
  },
} satisfies Prisma.VehicleDefaultArgs;

/** What the driver sees too. */
export const TRIP_SELECT = {
  id: true,
  number: true,
  customerName: true,
  customerPhone: true,
  pickupAddress: true,
  dropoffAddress: true,
  pickupAt: true,
  endsAt: true,
  timeZone: true,
  waitForCustomer: true,
  waitMinutes: true,
  appointment: true,
  returnAddress: true,
  instructions: true,
  status: true,
  startedAt: true,
  completedAt: true,
  cancelledAt: true,
  cancelReason: true,
  createdAt: true,
  updatedAt: true,
  vehicle: VEHICLE,
} satisfies Prisma.TripSelect;

export const ADMIN_TRIP_SELECT = {
  ...TRIP_SELECT,
  driver: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      phone: true,
      status: true,
    },
  },
} satisfies Prisma.TripSelect;

export type AdminTripRow = Prisma.TripGetPayload<{
  select: typeof ADMIN_TRIP_SELECT;
}>;

const PERSON = { select: { firstName: true, lastName: true, role: true } };

/** The whole story of one trip, for its own page. */
export const TRIP_DETAIL_SELECT = {
  ...ADMIN_TRIP_SELECT,
  events: {
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      type: true,
      status: true,
      detail: true,
      createdAt: true,
      actor: PERSON,
    },
  },
  assignments: {
    orderBy: { startedAt: 'desc' },
    select: {
      id: true,
      startedAt: true,
      endedAt: true,
      driver: { select: { id: true, firstName: true, lastName: true } },
      vehicle: { select: { id: true, plateNumber: true } },
    },
  },
  inspections: {
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      signedName: true,
      signedAt: true,
      suitable: true,
      vehicle: { select: { id: true, plateNumber: true } },
      checks: {
        where: { condition: 'DAMAGED' },
        select: { checkpoint: true, note: true },
      },
    },
  },
} satisfies Prisma.TripSelect;

/** Companies don't see the names of super admins, as in the activity log. */
export const toActorName = (actor: {
  firstName: string;
  lastName: string;
  role: UserRole;
}) =>
  actor.role === UserRole.SUPER_ADMIN
    ? 'FleetNemt'
    : `${actor.firstName} ${actor.lastName}`;
