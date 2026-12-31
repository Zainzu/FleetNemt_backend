import type { Message } from '../changes/changes.service';
import {
  NotificationType,
  type Trip,
  type Vehicle,
} from '../generated/prisma/client';
import { tripName } from './trips.constants';

type TripFacts = Pick<
  Trip,
  | 'id'
  | 'number'
  | 'customerName'
  | 'customerPhone'
  | 'pickupAddress'
  | 'dropoffAddress'
  | 'pickupAt'
  | 'timeZone'
  | 'waitForCustomer'
  | 'waitMinutes'
  | 'appointment'
  | 'instructions'
> & { vehicle: Pick<Vehicle, 'plateNumber' | 'make' | 'model'> | null };

export const formatTime = (
  at: Date,
  { timeZone }: Pick<Trip, 'timeZone'>,
): string =>
  at.toLocaleString('en-US', {
    timeZone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

function describeWait({
  waitForCustomer,
  waitMinutes,
  appointment,
}: TripFacts) {
  if (!waitForCustomer) return appointment && `Appointment: ${appointment}`;
  const wait = waitMinutes ? `Wait about ${waitMinutes} min` : 'Wait';
  return `${wait} for the customer${appointment ? ` (${appointment})` : ''}`;
}

/**
 * Everything the driver needs to know, in the notification itself. Mind that it names the customer
 * and shows on a locked phone: shorten it here if that is not wanted.
 */
const describeTrip = (trip: TripFacts) =>
  [
    `Customer: ${trip.customerName}, ${trip.customerPhone}`,
    `Pickup: ${formatTime(trip.pickupAt, trip)}, ${trip.pickupAddress}`,
    `Drop-off: ${trip.dropoffAddress}`,
    describeWait(trip),
    trip.vehicle &&
      `Vehicle: ${trip.vehicle.plateNumber}, ${trip.vehicle.make} ${trip.vehicle.model}`,
    trip.instructions && `Note: ${trip.instructions}`,
  ]
    .filter(Boolean)
    .join('\n');

const about = (
  trip: Pick<Trip, 'id'>,
  type: NotificationType,
  title: string,
  body: string,
): Message => ({ type, title, body, tripId: trip.id });

export const tripMessages = {
  assigned: (trip: TripFacts) =>
    about(
      trip,
      NotificationType.TRIP_ASSIGNED,
      `New trip ${tripName(trip)}`,
      describeTrip(trip),
    ),
  updated: (trip: TripFacts) =>
    about(
      trip,
      NotificationType.TRIP_UPDATED,
      `Trip ${tripName(trip)} was changed`,
      describeTrip(trip),
    ),
  unassigned: (trip: TripFacts) =>
    about(
      trip,
      NotificationType.TRIP_UNASSIGNED,
      `Trip ${tripName(trip)} is no longer yours`,
      `The trip of ${formatTime(trip.pickupAt, trip)} was given to someone else or taken back.`,
    ),
  cancelled: (trip: TripFacts, reason: string) =>
    about(
      trip,
      NotificationType.TRIP_CANCELLED,
      `Trip ${tripName(trip)} was cancelled`,
      `Pickup ${formatTime(trip.pickupAt, trip)}. Reason: ${reason}`,
    ),
  ready: (trip: TripFacts, note?: string) =>
    about(
      trip,
      NotificationType.TRIP_READY,
      `You can start trip ${tripName(trip)}`,
      `Your company approved the vehicle.${note ? ` ${note}` : ''}`,
    ),
  reinspect: (trip: TripFacts, note?: string) =>
    about(
      trip,
      NotificationType.TRIP_REINSPECTION,
      `Inspect the vehicle again for ${tripName(trip)}`,
      note ?? 'Your company asks for a new inspection.',
    ),
  started: (trip: TripFacts, driver: string) =>
    about(
      trip,
      NotificationType.TRIP_STARTED,
      `Trip ${tripName(trip)} started`,
      `${driver} is on the way to ${trip.customerName}.`,
    ),
  completed: (trip: TripFacts, driver: string) =>
    about(
      trip,
      NotificationType.TRIP_COMPLETED,
      `Trip ${tripName(trip)} completed`,
      `${driver} finished the trip of ${trip.customerName}.`,
    ),
};
