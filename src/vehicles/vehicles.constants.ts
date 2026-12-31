import { ActivityAction, VehicleStatus } from '../generated/prisma/client';

export const VEHICLE_ERRORS = {
  NOT_FOUND: 'Vehicle not found',
  PLATE_TAKEN: 'You already have a vehicle with this plate number',
  DRIVER_NOT_FOUND: 'Driver not found',
  VEHICLE_NOT_ACTIVE: 'Only an active vehicle can be given a driver',
  ON_TRIP: 'on a trip now. Wait until it is over, or cancel it first',
  DRIVER_NOT_ACTIVE: 'Only an active driver can be given a vehicle',
} as const;

export const VEHICLE_ERROR_CODES = {
  /** The vehicle or the driver is already taken: ask the user, then send `replace: true`. */
  ALREADY_ASSIGNED: 'ALREADY_ASSIGNED',
} as const;

export const VEHICLE_STATUS_ACTIVITY: Record<VehicleStatus, ActivityAction> = {
  ACTIVE: ActivityAction.VEHICLE_ACTIVATED,
  IN_MAINTENANCE: ActivityAction.VEHICLE_IN_MAINTENANCE,
  INACTIVE: ActivityAction.VEHICLE_DEACTIVATED,
};
