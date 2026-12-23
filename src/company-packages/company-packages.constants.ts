import { PackageAction } from '../generated/prisma/client';
import { PackageState } from './types/package-state';

export const COMPANY_PACKAGE_ERRORS = {
  NOT_AVAILABLE: 'Package not found or no longer available',
  COMPANY_NOT_FOUND: 'Company not found',
  PAUSED:
    'Your subscription is paused. Contact FleetNemt support to resume it.',
  tooManyDrivers: (active: number, max: number) =>
    `You have ${active} active drivers and this package allows ${max}. Deactivate ${active - max} first.`,
  companyHasTooManyDrivers: (active: number, max: number) =>
    `This company has ${active} active drivers and the package allows ${max}. The company must deactivate ${active - max} first.`,
  actionNotAllowed: (state: PackageState, action: PackageAction) =>
    state === PackageState.NONE
      ? 'This company has no subscription yet'
      : `A subscription that is ${state.toLowerCase()} can't be ${action.toLowerCase()}`,
} as const;

/** Machine-readable codes the frontend can branch on (sent as `errorCode`). */
export const COMPANY_PACKAGE_ERROR_CODES = {
  TOO_MANY_ACTIVE_DRIVERS: 'TOO_MANY_ACTIVE_DRIVERS',
  SUBSCRIPTION_PAUSED: 'SUBSCRIPTION_PAUSED',
} as const;

/** What a super admin can do to a running package (ACTIVATED is starting a new one). */
export const SUBSCRIPTION_ACTIONS = [
  PackageAction.EXTENDED,
  PackageAction.PAUSED,
  PackageAction.RESUMED,
  PackageAction.CANCELLED,
] as const;

export type SubscriptionAction = (typeof SUBSCRIPTION_ACTIONS)[number];

/** The actions allowed in each state. */
export const ALLOWED_ACTIONS: Record<PackageState, SubscriptionAction[]> = {
  ACTIVE: ['EXTENDED', 'PAUSED', 'CANCELLED'],
  PAUSED: ['RESUMED', 'EXTENDED', 'CANCELLED'],
  EXPIRED: ['EXTENDED'],
  CANCELLED: [],
  NONE: [],
};
