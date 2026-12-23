import { ClientType, UserRole } from '../generated/prisma/client';

/** The login pages. Each lets in one role: anyone else gets "Invalid email or password". */
export const LOGIN_PORTALS = {
  COMPANY: { clientType: ClientType.WEB, role: UserRole.COMPANY_ADMIN },
  ADMIN: { clientType: ClientType.WEB, role: UserRole.SUPER_ADMIN },
  DRIVER_APP: { clientType: ClientType.MOBILE, role: UserRole.DRIVER },
} as const;

export type LoginPortal = keyof typeof LOGIN_PORTALS;
