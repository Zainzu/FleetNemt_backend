import { PrismaService } from './prisma.service';

/** The `tx` client inside `prisma.client.$transaction(async (tx) => ...)`, soft delete included. */
export type PrismaTx = Parameters<
  Parameters<PrismaService['client']['$transaction']>[0]
>[0];
