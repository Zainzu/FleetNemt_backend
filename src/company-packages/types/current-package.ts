import { CompanyPackage } from '../../generated/prisma/client';

/** The company's current package row, plus whether it is still running. */
export type CurrentPackage = CompanyPackage & { isActive: boolean };
