import { ActivityAction } from '../generated/prisma/client';

/** The groups the log can be filtered by. */
export enum ActivityType {
  LOGIN = 'LOGIN',
  DRIVER = 'DRIVER',
  VEHICLE = 'VEHICLE',
  TRIP = 'TRIP',
  COMPANY = 'COMPANY',
  PACKAGE = 'PACKAGE',
  SUBSCRIPTION = 'SUBSCRIPTION',
  SUPPORT = 'SUPPORT',
  MFA = 'MFA',
}

/** Actions are named after their group (DRIVER_ADDED), except logging in. */
export const actionsOf = (type: ActivityType): ActivityAction[] =>
  type === ActivityType.LOGIN
    ? [ActivityAction.LOGGED_IN]
    : Object.values(ActivityAction).filter((a) => a.startsWith(`${type}_`));
