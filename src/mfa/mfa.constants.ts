import { HttpException, HttpStatus } from '@nestjs/common';

export const TOTP_PERIOD_SECONDS = 30;

/** Wrong codes in a row before every code is refused for a while, right or wrong. */
export const MFA_ATTEMPTS = { MAX: 5, LOCK_MINUTES: 15 } as const;

export const RECOVERY_CODE_COUNT = 10;

/** How long a QR code can be confirmed. */
export const MFA_SETUP_TTL_MINUTES = 15;

/** Why a code (or the password asked for with it) was refused. */
export const MFA_FAILURES = {
  WRONG_CODE: {
    status: HttpStatus.BAD_REQUEST, // not 401: clients must not try to refresh the login
    message: 'That code is not right. Check your authenticator app.',
    errorCode: 'MFA_WRONG_CODE',
  },
  CODE_USED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'That code was already used. Wait for the next one.',
    errorCode: 'MFA_CODE_USED',
  },
  WRONG_PASSWORD: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Your password is incorrect',
    errorCode: 'WRONG_PASSWORD',
  },
  LOCKED: {
    status: HttpStatus.TOO_MANY_REQUESTS,
    message: 'Too many wrong tries. Try again in 15 minutes.',
    errorCode: 'MFA_LOCKED',
  },
  SETUP_EXPIRED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'This QR code has expired. Start again.',
    errorCode: 'MFA_SETUP_EXPIRED',
  },
  LOGIN_EXPIRED: {
    status: HttpStatus.BAD_REQUEST,
    message: 'This took too long. Enter your password again.',
    errorCode: 'MFA_LOGIN_EXPIRED',
  },
} as const;

export type MfaFailure = keyof typeof MFA_FAILURES;

export const mfaError = (failure: MfaFailure): HttpException => {
  const { status, message, errorCode } = MFA_FAILURES[failure];
  return new HttpException({ message, errorCode }, status);
};
