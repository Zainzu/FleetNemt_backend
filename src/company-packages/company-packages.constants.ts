export const COMPANY_PACKAGE_ERRORS = {
  NOT_AVAILABLE: 'Package not found or no longer available',
  tooManyDrivers: (active: number, max: number) =>
    `You have ${active} active drivers and this package allows ${max}. Deactivate ${active - max} first.`,
} as const;

/** Machine-readable codes the frontend can branch on (sent as `errorCode`). */
export const COMPANY_PACKAGE_ERROR_CODES = {
  TOO_MANY_ACTIVE_DRIVERS: 'TOO_MANY_ACTIVE_DRIVERS',
} as const;
