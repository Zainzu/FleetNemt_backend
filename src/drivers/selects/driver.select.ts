import { Prisma } from '../../generated/prisma/client';

/** What a company admin sees about a driver (never passwordHash). */
export const DRIVER_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  status: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;
