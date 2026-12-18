import { ClientType, UserRole } from '../generated/prisma/client';

/** Which roles may log in on which client. */
export const CLIENT_ROLES: Record<ClientType, UserRole[]> = {
  [ClientType.WEB]: [UserRole.SUPER_ADMIN, UserRole.COMPANY_ADMIN],
  [ClientType.MOBILE]: [UserRole.DRIVER],
};
