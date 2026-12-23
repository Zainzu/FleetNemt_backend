/** A company's package situation, derived from its current company package. */
export const PackageState = {
  ACTIVE: 'ACTIVE', // current package still running
  PAUSED: 'PAUSED', // stopped by a super admin, days left are kept
  EXPIRED: 'EXPIRED', // current package past its end date
  CANCELLED: 'CANCELLED', // ended early by a super admin
  NONE: 'NONE', // never bought a package
} as const;

export type PackageState = (typeof PackageState)[keyof typeof PackageState];
