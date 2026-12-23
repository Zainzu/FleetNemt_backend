import { CompanyPackage } from '../../generated/prisma/client';
import { PackageState } from './package-state';

/** The company's current package row, plus its state and whether it is usable now. */
export type CurrentPackage = CompanyPackage & {
  isActive: boolean;
  state: PackageState;
};
