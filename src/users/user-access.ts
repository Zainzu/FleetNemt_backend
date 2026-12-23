import {
  packageStateOf,
  packageStateWhere,
} from '../company-packages/package-state';
import { PackageState } from '../company-packages/types/package-state';
import {
  CompanyStatus,
  Prisma,
  UserRole,
  UserStatus,
} from '../generated/prisma/client';

/** Whether a user can log in, and if not, why. */
export enum UserAccess {
  ACTIVE = 'ACTIVE',
  /** Hasn't verified their email or accepted their invitation. */
  PENDING = 'PENDING',
  /** Deactivated individually, e.g. a driver by their company. */
  DEACTIVATED = 'DEACTIVATED',
  /** Their company is suspended or deactivated, which blocks everyone in it. */
  COMPANY_BLOCKED = 'COMPANY_BLOCKED',
  /** A driver whose company's package is paused, cancelled, expired or missing. */
  NO_SUBSCRIPTION = 'NO_SUBSCRIPTION',
}

const COMPANY_BLOCKED: Prisma.UserWhereInput = {
  company: { is: { status: { not: CompanyStatus.ACTIVE } } },
};

const VERIFIED: Prisma.UserWhereInput = {
  NOT: COMPANY_BLOCKED,
  status: UserStatus.ACTIVE,
  emailVerifiedAt: { not: null },
};

/** The same rules as accessOf, as a filter. */
export function accessWhere(access: UserAccess): Prisma.UserWhereInput {
  const noSubscription: Prisma.UserWhereInput = {
    role: UserRole.DRIVER,
    company: {
      is: { companyPackages: { none: packageStateWhere(PackageState.ACTIVE) } },
    },
  };
  switch (access) {
    case UserAccess.COMPANY_BLOCKED:
      return COMPANY_BLOCKED;
    case UserAccess.DEACTIVATED:
      return { NOT: COMPANY_BLOCKED, status: { not: UserStatus.ACTIVE } };
    case UserAccess.PENDING:
      return { ...VERIFIED, emailVerifiedAt: null };
    case UserAccess.NO_SUBSCRIPTION:
      return { AND: [VERIFIED, noSubscription] };
    case UserAccess.ACTIVE:
      return { AND: [VERIFIED, { NOT: noSubscription }] };
  }
}

export function accessOf(user: {
  role: UserRole;
  status: UserStatus;
  emailVerifiedAt: Date | null;
  company: {
    status: CompanyStatus;
    companyPackages: Parameters<typeof packageStateOf>[0][];
  } | null;
}): UserAccess {
  if (user.company && user.company.status !== CompanyStatus.ACTIVE) {
    return UserAccess.COMPANY_BLOCKED;
  }
  if (user.status !== UserStatus.ACTIVE) return UserAccess.DEACTIVATED;
  if (!user.emailVerifiedAt) return UserAccess.PENDING;
  if (
    user.role === UserRole.DRIVER &&
    packageStateOf(user.company?.companyPackages[0]) !== PackageState.ACTIVE
  ) {
    return UserAccess.NO_SUBSCRIPTION;
  }
  return UserAccess.ACTIVE;
}
