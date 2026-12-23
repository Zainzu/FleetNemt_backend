import { CompanyStatus, Prisma, UserStatus } from '../generated/prisma/client';

/** Whether a user can log in, and if not, why. */
export enum UserAccess {
  ACTIVE = 'ACTIVE',
  /** Hasn't verified their email or accepted their invitation. */
  PENDING = 'PENDING',
  /** Deactivated individually, e.g. a driver by their company. */
  DEACTIVATED = 'DEACTIVATED',
  /** Their company is suspended or deactivated, which blocks everyone in it. */
  COMPANY_BLOCKED = 'COMPANY_BLOCKED',
}

const COMPANY_BLOCKED: Prisma.UserWhereInput = {
  company: { is: { status: { not: CompanyStatus.ACTIVE } } },
};

/** The same rules as accessOf, as a filter. */
export const ACCESS_WHERE: Record<UserAccess, Prisma.UserWhereInput> = {
  [UserAccess.COMPANY_BLOCKED]: COMPANY_BLOCKED,
  [UserAccess.DEACTIVATED]: {
    NOT: COMPANY_BLOCKED,
    status: { not: UserStatus.ACTIVE },
  },
  [UserAccess.PENDING]: {
    NOT: COMPANY_BLOCKED,
    status: UserStatus.ACTIVE,
    emailVerifiedAt: null,
  },
  [UserAccess.ACTIVE]: {
    NOT: COMPANY_BLOCKED,
    status: UserStatus.ACTIVE,
    emailVerifiedAt: { not: null },
  },
};

export function accessOf(user: {
  status: UserStatus;
  emailVerifiedAt: Date | null;
  company: { status: CompanyStatus } | null;
}): UserAccess {
  if (user.company && user.company.status !== CompanyStatus.ACTIVE) {
    return UserAccess.COMPANY_BLOCKED;
  }
  if (user.status !== UserStatus.ACTIVE) return UserAccess.DEACTIVATED;
  return user.emailVerifiedAt ? UserAccess.ACTIVE : UserAccess.PENDING;
}
