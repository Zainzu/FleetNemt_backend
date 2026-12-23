import {
  CompanyStatus,
  UserRole,
  UserStatus,
} from '../../generated/prisma/client';

/** The user fields needed to decide whether they may sign in. */
export interface AccountState {
  role: UserRole;
  status: UserStatus;
  deletedAt: Date | null;
  company: {
    status: CompanyStatus;
    deletedAt: Date | null;
    /** Only the current one: see COMPANY_ACCESS. */
    companyPackages: {
      endsAt: Date;
      pausedAt: Date | null;
      cancelledAt: Date | null;
    }[];
  } | null;
}
