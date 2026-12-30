export const INSPECTION_ERRORS = {
  INCOMPLETE: 'Mark every checkpoint once as Good or Damaged',
  NOTE_REQUIRED: 'Describe every damaged checkpoint',
  ANGLES_REQUIRED: 'Add one photo of the front, left, right and rear',
  PHOTO_PLACE: 'A damage photo must belong to a damaged checkpoint',
  PHOTOS_MISSING: 'Some photos have not been uploaded',
  WRONG_NAME: 'Sign with your full name as it is on your account',
  NOT_YOUR_VEHICLE: 'This vehicle was not assigned to you',
  ID_TAKEN: 'This id is already in use',
} as const;

/** How long a signed inspection lets the driver clock in. */
export const INSPECTION_VALID_HOURS = 12;
