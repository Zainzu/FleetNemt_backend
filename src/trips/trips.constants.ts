export const TRIP_ERRORS = {
  NOT_FOUND: 'Trip not found',
  ALREADY_STARTED: 'This trip has already started or is over',
  OVER: 'This trip is already over',
  IN_THE_PAST: 'The pickup time is in the past',
  DRIVER_NOT_FOUND: 'Driver not found',
  VEHICLE_NOT_FOUND: 'Vehicle not found',
  NOT_ASSIGNED: 'This trip has no driver',
  NOTHING_TO_REVIEW: 'This trip has no failed inspection to decide on',
  VEHICLE_OUT_OF_USE:
    'The vehicle is not in service. Set it active or assign another one first',
  WRONG_ORDER: 'This step is not possible now. Refresh the trip',
  INSPECTION_EXPIRED: 'The inspection is too old. Inspect the vehicle again',
  VEHICLE_UNAVAILABLE:
    'The vehicle is not in service. Your company has to assign another one',
  VEHICLE_ON_TRIP: 'The vehicle is still on another trip',
  DRIVER_ON_TRIP: 'Complete your current trip first',
} as const;

export const TRIP_ERROR_CODES = {
  /** The driver or vehicle isn't free at that time. */
  NOT_AVAILABLE: 'NOT_AVAILABLE',
  INSPECTION_EXPIRED: 'INSPECTION_EXPIRED',
} as const;

/** Numbers start here, so the first trip isn't "TRP-1". */
export const FIRST_TRIP_NUMBER = 1001;

export const tripName = (trip: { number: number }) => `TRP-${trip.number}`;
