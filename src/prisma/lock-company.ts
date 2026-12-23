import { PrismaTx } from './prisma-tx.type';

/**
 * Makes changes to one company's drivers, vehicles and package wait for each other until the
 * transaction ends. False if the company doesn't exist.
 * NO KEY: rows that only point to the company (e.g. activity) can still be added meanwhile.
 */
export async function lockCompany(
  tx: PrismaTx,
  companyId: string,
): Promise<boolean> {
  const found = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM companies
    WHERE id = ${companyId}::uuid AND "deletedAt" IS NULL FOR NO KEY UPDATE`;
  return found.length > 0;
}
