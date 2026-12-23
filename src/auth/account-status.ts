import { CompanyStatus, UserStatus } from '../generated/prisma/client';
import { AUTH_ERRORS } from './auth.constants';
import { AccountState } from './types/account-state';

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
  return null;
}
