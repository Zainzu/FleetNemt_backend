import { Prisma } from '../../generated/prisma/client';

export const INSPECTION_SELECT = {
  id: true,
  signedName: true,
  signedAt: true,
  createdAt: true,
  vehicle: {
    select: { id: true, plateNumber: true, make: true, model: true },
  },
} satisfies Prisma.InspectionSelect;
