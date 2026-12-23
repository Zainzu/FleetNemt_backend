import { Prisma } from '../generated/prisma/client';
import { PackageState } from './types/package-state';

/** The columns packageStateOf needs. */
export const PACKAGE_STATE_SELECT = {
  endsAt: true,
  pausedAt: true,
  cancelledAt: true,
} satisfies Prisma.CompanyPackageSelect;

type PackageDates = {
  endsAt: Date;
  pausedAt: Date | null;
  cancelledAt: Date | null;
};

/** The one place that decides a package's state. Pass the company's current package. */
export function packageStateOf(
  current: PackageDates | null | undefined,
): PackageState {
  if (!current) return PackageState.NONE;
  if (current.cancelledAt) return PackageState.CANCELLED;
  if (current.pausedAt) return PackageState.PAUSED;
  return current.endsAt > new Date()
    ? PackageState.ACTIVE
    : PackageState.EXPIRED;
}

/** The same rules as packageStateOf, as a filter on a company's packages. */
export function packageStateWhere(
  state: Exclude<PackageState, 'NONE'>,
): Prisma.CompanyPackageWhereInput {
  const now = new Date();
  const running = { isCurrent: true, cancelledAt: null, pausedAt: null };
  switch (state) {
    case PackageState.ACTIVE:
      return { ...running, endsAt: { gt: now } };
    case PackageState.EXPIRED:
      return { ...running, endsAt: { lte: now } };
    case PackageState.PAUSED:
      return { isCurrent: true, cancelledAt: null, pausedAt: { not: null } };
    case PackageState.CANCELLED:
      return { isCurrent: true, cancelledAt: { not: null } };
  }
}
