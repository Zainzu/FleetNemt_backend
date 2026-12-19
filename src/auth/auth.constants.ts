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
  EMAIL_TAKEN: 'An account with this email already exists',
  EMAIL_NOT_VERIFIED:
    "Your email is not verified. We've sent a verification code to your email.",
  INVALID_CODE: 'Invalid or expired verification code',
  EMAIL_ALREADY_VERIFIED: 'This email is already verified. Please log in.',
} as const;

/** Machine-readable codes the frontend can branch on (sent as `errorCode`). */
export const AUTH_ERROR_CODES = {
  EMAIL_NOT_VERIFIED: 'EMAIL_NOT_VERIFIED',
  EMAIL_ALREADY_VERIFIED: 'EMAIL_ALREADY_VERIFIED',
} as const;

export const VERIFICATION_CODE = {
  TTL_MINUTES: 10,
  MAX_ATTEMPTS: 5,
  RESEND_COOLDOWN_SECONDS: 60,
} as const;
