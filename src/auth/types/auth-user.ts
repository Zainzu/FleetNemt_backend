import { UserRole } from '../../generated/prisma/client';

/** What JwtAuthGuard puts on req.user for every authenticated request. */
export interface AuthUser {
  id: string;
  role: UserRole;
  companyId: string | null;
  sessionId?: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}
