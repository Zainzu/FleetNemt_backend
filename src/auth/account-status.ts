import {
  PACKAGE_STATE_SELECT,
  packageStateOf,
} from '../company-packages/package-state';
import { PackageState } from '../company-packages/types/package-state';
import {
  CompanyStatus,
  Prisma,
  UserRole,
  UserStatus,
} from '../generated/prisma/client';
import { AUTH_ERRORS } from './auth.constants';
import { AccountState } from './types/account-state';

/** What to load of a user's company for inactiveReason. */
export const COMPANY_ACCESS = {
  select: {
    status: true,
    deletedAt: true,
    companyPackages: {
      where: { isCurrent: true },
      select: PACKAGE_STATE_SELECT,
    },
  },
} satisfies Prisma.User$companyArgs;

/**
 * Why this user may not use the system right now, or null if they may.
 * Shared by login, refresh and JwtAuthGuard so the rule can't drift apart.
 */
export function inactiveReason(user: AccountState): string | null {
  if (user.deletedAt) return AUTH_ERRORS.ACCOUNT_NOT_FOUND;
  if (user.status !== UserStatus.ACTIVE) return AUTH_ERRORS.ACCOUNT_BLOCKED;
  if (
    user.company &&
    (user.company.deletedAt || user.company.status !== CompanyStatus.ACTIVE)
  ) {
    return user.company.status === CompanyStatus.DEACTIVATED
      ? AUTH_ERRORS.COMPANY_DEACTIVATED
      : AUTH_ERRORS.COMPANY_SUSPENDED;
  }
  // Only drivers: the company admin must get in to see the status and choose a package.
  if (
    user.role === UserRole.DRIVER &&
    packageStateOf(user.company?.companyPackages[0]) !== PackageState.ACTIVE
  ) {
    return AUTH_ERRORS.NO_ACTIVE_SUBSCRIPTION;
  }
  return null;
}

/** Whether this login may not be used because a super admin skipped, or predates, the MFA step. */
export const needsMfa = (
  user: { role: UserRole },
  session: { mfaVerifiedAt: Date | null },
): boolean => user.role === UserRole.SUPER_ADMIN && !session.mfaVerifiedAt;
