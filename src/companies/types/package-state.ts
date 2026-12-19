/** A company's package situation, derived from its current company package. */
export const PackageState = {
  ACTIVE: 'ACTIVE', // current package still running
  EXPIRED: 'EXPIRED', // current package past its end date
  NONE: 'NONE', // never bought a package
} as const;

export type PackageState = (typeof PackageState)[keyof typeof PackageState];
