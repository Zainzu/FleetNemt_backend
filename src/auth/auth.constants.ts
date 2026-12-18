export const REFRESH_COOKIE = {
  name: 'refresh_token',
  path: '/api/auth', // the browser only sends it to auth endpoints
} as const;

export const AUTH_ERRORS = {
  INVALID_CREDENTIALS: 'Invalid email or password',
  SESSION_EXPIRED: 'Session expired, please log in again',
  MISSING_ACCESS_TOKEN: 'Missing access token',
  INVALID_ACCESS_TOKEN: 'Invalid or expired access token',
  ACCOUNT_NOT_FOUND: 'Account not found',
  ACCOUNT_BLOCKED: 'Your account is blocked',
  COMPANY_SUSPENDED: 'Your company account is suspended',
  FORBIDDEN_ROLE: 'You do not have permission for this action',
} as const;
