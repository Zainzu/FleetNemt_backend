import {
  CompanyStatus,
  ImpersonationEndReason,
  Prisma,
  UserRole,
  UserStatus,
} from '../generated/prisma/client';

/** What to load of an impersonation to know whether it still counts. */
export const IMPERSONATION_STATE_SELECT = {
  id: true,
  superAdminId: true,
  companyId: true,
  startedAt: true,
  expiresAt: true,
  endedAt: true,
  endReason: true,
  company: { select: { name: true, status: true, deletedAt: true } },
  session: { select: { revokedAt: true, expiresAt: true } },
  superAdmin: { select: { role: true, status: true, deletedAt: true } },
} satisfies Prisma.ImpersonationSessionSelect;

export type ImpersonationState = Prisma.ImpersonationSessionGetPayload<{
  select: typeof IMPERSONATION_STATE_SELECT;
}>;

export interface ImpersonationEnd {
  reason: ImpersonationEndReason;
  at: Date;
}

/**
 * Why and when an impersonation stopped, or null while it is running. Shared by the guard and the
 * audit log, so they can't disagree.
 */
export function endOf(
  state: ImpersonationState,
  now = new Date(),
): ImpersonationEnd | null {
  const { endedAt, endReason, expiresAt, company, session, superAdmin } = state;
  if (endedAt) return { reason: endReason!, at: endedAt }; // set together: DB CHECK

  const ends: ImpersonationEnd[] = [];
  const add = (reason: ImpersonationEndReason, at: Date | null) => {
    if (at && at <= now) ends.push({ reason, at });
  };
  add(ImpersonationEndReason.EXPIRED, expiresAt);
  add(ImpersonationEndReason.LOGIN_ENDED, session.revokedAt);
  add(ImpersonationEndReason.LOGIN_ENDED, session.expiresAt);
  if (
    superAdmin.deletedAt ||
    superAdmin.status !== UserStatus.ACTIVE ||
    superAdmin.role !== UserRole.SUPER_ADMIN
  ) {
    add(ImpersonationEndReason.ACCESS_REMOVED, now);
  }
  if (company.deletedAt || company.status !== CompanyStatus.ACTIVE) {
    add(ImpersonationEndReason.COMPANY_BLOCKED, now);
  }
  // Whatever happened first is what ended it.
  ends.sort((a, b) => a.at.getTime() - b.at.getTime());
  return ends[0] ?? null;
}
