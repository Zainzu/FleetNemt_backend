export const INSPECTION_ERRORS = {
  INCOMPLETE: 'Mark every checkpoint once as Good or Damaged',
  NOTE_REQUIRED: 'Describe every damaged checkpoint',
  ANGLES_REQUIRED: 'Add one photo of the front, left, right and rear',
  PHOTO_PLACE: 'A damage photo must belong to a damaged checkpoint',
  PHOTOS_MISSING: 'Some photos have not been uploaded',
  WRONG_NAME: 'Sign with your full name as it is on your account',
  NOT_YOUR_VEHICLE: 'This vehicle was not assigned to you',
  NOT_YOUR_TRIP: 'This trip was not assigned to you with this vehicle',
  SUITABLE_REQUIRED: 'Say whether the vehicle is suitable for the trip',
  NOT_SUITABLE_WHY:
    'Mark what is wrong as Damaged when the vehicle is not suitable',
  ID_TAKEN: 'This id is already in use',
} as const;

/** How long a signed inspection lets the driver clock in, or start the trip it was made for. */
export const INSPECTION_VALID_HOURS = 12;
