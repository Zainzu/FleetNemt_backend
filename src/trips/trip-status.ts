import { TripStatus } from '../generated/prisma/client';

/** Has a driver and vehicle but hasn't set off: they can still be changed. */
export const ASSIGNED_STATUSES: TripStatus[] = [
  TripStatus.ASSIGNED,
  TripStatus.INSPECTION_REQUIRED,
  TripStatus.INSPECTION_FAILED,
  TripStatus.READY_TO_START,
];

export const UPCOMING_STATUSES: TripStatus[] = [
  TripStatus.PENDING,
  ...ASSIGNED_STATUSES,
];

/** On the road. At most one per driver and per vehicle (unique indexes in the add_trips migration). */
export const UNDERWAY_STATUSES: TripStatus[] = [
  TripStatus.IN_PROGRESS,
  TripStatus.CUSTOMER_PICKED_UP,
  TripStatus.CUSTOMER_DROPPED_OFF,
  TripStatus.WAITING_FOR_CUSTOMER,
  TripStatus.RETURN_JOURNEY,
];

export const OVER_STATUSES: TripStatus[] = [
  TripStatus.COMPLETED,
  TripStatus.CANCELLED,
];

/** What the driver can do next. Everything before READY_TO_START moves by itself or by an admin. */
export function nextStatuses(trip: {
  status: TripStatus;
  waitForCustomer: boolean;
}): TripStatus[] {
  switch (trip.status) {
    case TripStatus.READY_TO_START:
      return [TripStatus.IN_PROGRESS];
    case TripStatus.IN_PROGRESS:
      return [TripStatus.CUSTOMER_PICKED_UP];
    case TripStatus.CUSTOMER_PICKED_UP:
      return [TripStatus.CUSTOMER_DROPPED_OFF];
    case TripStatus.CUSTOMER_DROPPED_OFF:
      return trip.waitForCustomer
        ? [TripStatus.WAITING_FOR_CUSTOMER]
        : [TripStatus.COMPLETED];
    case TripStatus.WAITING_FOR_CUSTOMER:
      // Completed: the customer doesn't come back, e.g. was kept in hospital.
      return [TripStatus.RETURN_JOURNEY, TripStatus.COMPLETED];
    case TripStatus.RETURN_JOURNEY:
      return [TripStatus.COMPLETED];
    default:
      return [];
  }
}
