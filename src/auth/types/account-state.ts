import { CompanyStatus, UserStatus } from '../../generated/prisma/client';

/** The user fields needed to decide whether they may sign in. */
export interface AccountState {
  status: UserStatus;
  deletedAt: Date | null;
  company: { status: CompanyStatus; deletedAt: Date | null } | null;
}
