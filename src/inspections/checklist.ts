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
  ],
  /** All required. */
  photoAngles: [
    { key: PhotoAngle.FRONT, label: 'Front View' },
    { key: PhotoAngle.LEFT, label: 'Left Side' },
    { key: PhotoAngle.RIGHT, label: 'Right Side' },
    { key: PhotoAngle.REAR, label: 'Rear View' },
  ],
};

export const CHECKPOINT_KEYS = CHECKLIST.categories.flatMap((category) =>
  category.checkpoints.map(({ key }) => key),
);
