export const DRIVER_ERRORS = {
  NOT_FOUND: 'Driver not found',
  EMAIL_TAKEN: 'An account with this email already exists',
  NO_ACTIVE_PACKAGE: 'Your company has no active package',
  limitReached: (max: number) =>
    `Your package allows ${max} active drivers. Deactivate a driver or upgrade your package.`,
} as const;

export const DRIVER_ERROR_CODES = {
  DRIVER_LIMIT_REACHED: 'DRIVER_LIMIT_REACHED',
  NO_ACTIVE_PACKAGE: 'NO_ACTIVE_PACKAGE',
} as const;
