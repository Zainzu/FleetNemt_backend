export const SHIFT_ERRORS = {
  NO_VEHICLE: 'You have no vehicle or trip assigned. Contact your company.',
  INSPECTION_REQUIRED:
    'Submit a signed inspection of your vehicle before you clock in',
  NOT_CLOCKED_IN: 'You are not clocked in',
} as const;

export const SHIFT_ERROR_CODES = {
  NO_VEHICLE: 'NO_VEHICLE',
  INSPECTION_REQUIRED: 'INSPECTION_REQUIRED',
} as const;
