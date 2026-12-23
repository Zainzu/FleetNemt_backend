import { CompanyStatus } from '../generated/prisma/client';

export const COMPANY_ERRORS = {
  NOT_FOUND: 'Company not found',
  NOTHING_TO_UPDATE: 'Send a name or an address to update',
  EMAIL_TAKEN: 'An account with this email already exists',
  NO_PENDING_INVITATION: 'This company has no pending invitation',
  invalidTransition: (from: CompanyStatus, to: CompanyStatus) =>
    `A ${from.toLowerCase()} company can't be changed to ${to.toLowerCase()}`,
} as const;

/** The statuses a company may move to from each status. */
export const STATUS_TRANSITIONS: Record<CompanyStatus, CompanyStatus[]> = {
  ACTIVE: [CompanyStatus.SUSPENDED, CompanyStatus.DEACTIVATED],
  SUSPENDED: [CompanyStatus.ACTIVE, CompanyStatus.DEACTIVATED],
  DEACTIVATED: [CompanyStatus.ACTIVE],
};
