import { Prisma } from '../../generated/prisma/client';

/** User fields that are safe to send to the client: never passwordHash. */
export const PROFILE_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  role: true,
  status: true,
  companyId: true,
  lastLoginAt: true,
  company: { select: { id: true, name: true, address: true, status: true } },
} satisfies Prisma.UserSelect;

export type UserProfile = Prisma.UserGetPayload<{
  select: typeof PROFILE_SELECT;
}>;
