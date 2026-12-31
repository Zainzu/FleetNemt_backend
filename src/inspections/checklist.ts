import { PhotoAngle } from '../generated/prisma/client';

/**
 * What a driver checks before a trip. The app shows it as it comes and keeps a copy for when it's
 * offline, so a phone may still send an inspection made with the previous list: keep every key
 * that was ever used valid when changing it (see assertComplete in InspectionsService).
 */
export const CHECKLIST = {
  categories: [
    {
      key: 'brakes',
      title: 'Brakes & Air System',
      checkpoints: [
        { key: 'brakes.service', label: 'Service brakes' },
        { key: 'brakes.parking', label: 'Parking brake' },
        { key: 'brakes.air', label: 'Air pressure & warning lights' },
      ],
    },
    {
      key: 'tires',
      title: 'Tires & Wheels',
      checkpoints: [
        { key: 'tires.tread', label: 'Tread & sidewalls' },
        { key: 'tires.pressure', label: 'Tire pressure' },
        { key: 'tires.wheels', label: 'Wheels & lug nuts' },
      ],
    },
    {
      key: 'lights',
      title: 'Lights & Reflectors',
      checkpoints: [
        { key: 'lights.head', label: 'Headlights' },
        { key: 'lights.brake', label: 'Brake & tail lights' },
        { key: 'lights.signals', label: 'Turn signals & hazards' },
        { key: 'lights.reflectors', label: 'Reflectors' },
      ],
    },
    {
      key: 'engine',
      title: 'Engine & Fuel',
      checkpoints: [
        { key: 'engine.condition', label: 'Engine condition' },
        { key: 'engine.fuel', label: 'Fuel level' },
      ],
    },
    {
      key: 'fluids',
      title: 'Fluid Levels',
      checkpoints: [
        { key: 'fluids.oil', label: 'Engine oil' },
        { key: 'fluids.coolant', label: 'Coolant' },
        { key: 'fluids.leaks', label: 'No visible leaks' },
      ],
    },
    {
      key: 'glass',
      title: 'Mirrors & Windshield',
      checkpoints: [
        { key: 'glass.mirrors', label: 'Mirrors' },
        { key: 'glass.windshield', label: 'Windshield' },
        { key: 'glass.wipers', label: 'Wipers & washer' },
      ],
    },
    {
      key: 'body',
      title: 'Body & Cleanliness',
      checkpoints: [
        { key: 'body.exterior', label: 'Body, no visible damage' },
        { key: 'body.clean', label: 'Clean inside and out' },
      ],
    },
  ],
  /** All required. */
  photoAngles: [
    { key: PhotoAngle.FRONT, label: 'Front View' },
    { key: PhotoAngle.LEFT, label: 'Left Side' },
    { key: PhotoAngle.RIGHT, label: 'Right Side' },
    { key: PhotoAngle.REAR, label: 'Rear View' },
  ],
};

const CHECKPOINTS = CHECKLIST.categories.flatMap(
  ({ checkpoints }) => checkpoints,
);

export const CHECKPOINT_KEYS = CHECKPOINTS.map(({ key }) => key);

/** Added with trips. A phone with the list from before doesn't have them, so only trips need them. */
const ADDED_WITH_TRIPS = ['engine.', 'body.'];
export const BASIC_CHECKPOINT_KEYS = CHECKPOINT_KEYS.filter(
  (key) => !ADDED_WITH_TRIPS.some((prefix) => key.startsWith(prefix)),
);

export const checkpointLabel = (key: string): string =>
  CHECKPOINTS.find((checkpoint) => checkpoint.key === key)?.label ?? key;
