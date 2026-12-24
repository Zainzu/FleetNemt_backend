export const IMPERSONATION_ERRORS = {
  TOO_MANY_ATTEMPTS: 'Too many wrong passwords. Try again in 15 minutes.',
  COMPANY_NOT_FOUND: 'Company not found',
  COMPANY_NOT_ACTIVE: 'Only an active company can be impersonated',
  ALREADY_STARTED:
    'This login changed meanwhile. Reload the page and try again.',
  NOT_IMPERSONATING: 'You are not impersonating a company',
  ENDED: 'This impersonation has ended. Exit to return to your own account.',
  BLOCKED: 'This is not available while impersonating a company',
  MODE_CHANGED: 'This page is out of date. Reload it to continue.',
} as const;

/** Machine-readable codes the frontend can branch on (sent as `errorCode`). */
export const IMPERSONATION_ERROR_CODES = {
  ENDED: 'IMPERSONATION_ENDED',
  BLOCKED: 'BLOCKED_WHILE_IMPERSONATING',
  MODE_CHANGED: 'SESSION_MODE_CHANGED',
} as const;

/** Wrong passwords before starting is refused, right password or not. */
export const PASSWORD_ATTEMPTS = { MAX: 5, WINDOW_MINUTES: 15 } as const;

/** Failed starts kept per person per hour, so nobody can flood a log that can't be cleaned. */
export const MAX_FAILED_STARTS_LOGGED = 30;
