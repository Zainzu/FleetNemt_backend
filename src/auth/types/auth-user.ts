import { UserRole } from '../../generated/prisma/client';

export interface ActiveImpersonation {
  id: string;
  startedAt: Date;
  expiresAt: Date;
  /** Over, but not exited yet: ImpersonationGuard only lets the user exit. */
  ended: boolean;
}

/** What JwtAuthGuard puts on req.user for every authenticated request. */
export interface AuthUser {
  /** Always the person who logged in, also while impersonating. */
  id: string;
  /** While impersonating: COMPANY_ADMIN and the company's id, never the person's own. */
  role: UserRole;
  companyId: string | null;
  sessionId: string;
  /** Set while a super admin impersonates companyId. */
  impersonation?: ActiveImpersonation;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}
