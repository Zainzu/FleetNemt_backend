import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ActivityService } from '../activity/activity.service';
import { ChangesService } from '../changes/changes.service';
import { paginate } from '../common/responses/paginated.result';
import {
  ActivityAction,
  Prisma,
  TripEventType,
  TripStatus,
  UserStatus,
  VehicleStatus,
} from '../generated/prisma/client';
import { checkpointLabel } from '../inspections/checklist';
import { PrismaTx } from '../prisma/prisma-tx.type';
import { PrismaService } from '../prisma/prisma.service';
import { ListTripsQueryDto, TripView } from './dto/list-trips-query.dto';
import { SaveTripDto } from './dto/save-trip.dto';
import {
  ADMIN_TRIP_SELECT,
  AdminTripRow,
  toActorName,
  TRIP_DETAIL_SELECT,
} from './selects/trip.select';
import { TripAssignmentsService } from './trip-assignments.service';
import { addTripEvent, endTripAssignment } from './trip-history';
import { formatTime, tripMessages } from './trip-messages';
import {
  ASSIGNED_STATUSES,
  OVER_STATUSES,
  UNDERWAY_STATUSES,
  UPCOMING_STATUSES,
} from './trip-status';
import { FIRST_TRIP_NUMBER, TRIP_ERRORS, tripName } from './trips.constants';

/** "As soon as possible" is planned for now, and typing takes a while. */
const PAST_GRACE_MS = 15 * 60_000;

const FIELD_LABELS = {
  customerName: 'Customer',
  customerPhone: 'Phone',
  pickupAddress: 'Pickup address',
  dropoffAddress: 'Drop-off address',
  pickupAt: 'Pickup time',
  endsAt: 'Duration',
  waitForCustomer: 'Waiting',
  waitMinutes: 'Waiting time',
  appointment: 'Appointment',
  returnAddress: 'Return address',
  instructions: 'Instructions',
} as const;

/** The trip's columns. Waiting details without waiting would only confuse the driver. */
function toColumns(dto: SaveTripDto) {
  const { durationMinutes, waitMinutes, returnAddress, ...trip } = dto;
  return {
    ...trip,
    endsAt: new Date(trip.pickupAt.getTime() + durationMinutes * 60_000),
    waitMinutes: (trip.waitForCustomer && waitMinutes) || null,
    returnAddress: (trip.waitForCustomer && returnAddress) || null,
    appointment: trip.appointment || null,
    instructions: trip.instructions || null,
  };
}

/** Why the trip can't go ahead as it is, for the admin. null = it can. */
function findProblem(trip: AdminTripRow, duringLeave: Set<string>) {
  if (trip.status === TripStatus.INSPECTION_FAILED) return 'Inspection failed';
  if (!ASSIGNED_STATUSES.includes(trip.status)) return null;
  if (trip.driver?.status !== UserStatus.ACTIVE) return 'Driver is inactive';
  if (duringLeave.has(trip.id)) return 'Driver is on leave';
  if (trip.vehicle?.status !== VehicleStatus.ACTIVE) {
    return 'Vehicle is out of service';
  }
  return null;
}

/**
 * Trips of ONE company, like VehiclesService: every method takes the caller's companyId and every
 * query is scoped to it. Who drives them is in TripAssignmentsService.
 */
@Injectable()
export class TripsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    private readonly changes: ChangesService,
    private readonly assignments: TripAssignmentsService,
  ) {}

  create(companyId: string, dto: SaveTripDto, actorId: string) {
    this.assertNotPast(dto.pickupAt);
    return this.changes.run(companyId, async (tx) => {
      // Safe: ChangesService lets one change per company in at a time.
      const last = await tx.trip.aggregate({
        where: { companyId },
        _max: { number: true },
      });
      const trip = await tx.trip.create({
        data: {
          ...toColumns(dto),
          companyId,
          createdById: actorId,
          number: (last._max.number ?? FIRST_TRIP_NUMBER - 1) + 1,
        },
        select: ADMIN_TRIP_SELECT,
      });
      await addTripEvent(tx, {
        tripId: trip.id,
        type: TripEventType.CREATED,
        status: trip.status,
        actorId,
      });
      await this.activity.record(tx, {
        action: ActivityAction.TRIP_CREATED,
        actorId,
        companyId,
        targetName: tripName(trip),
        detail: `For ${trip.customerName}`,
      });
      return { ...trip, problem: null };
    });
  }

  async findAll(companyId: string, query: ListTripsQueryDto) {
    const { page, limit, view } = query;
    const duringLeave = await this.findDuringLeave(companyId);
    const where = this.buildWhere(companyId, query, duringLeave);
    // What is still to come: soonest first. Everything else: newest first.
    const order =
      view && view !== TripView.COMPLETED && view !== TripView.CANCELLED
        ? 'asc'
        : 'desc';

    const [rows, total] = await Promise.all([
      this.prisma.client.trip.findMany({
        where,
        orderBy: [{ pickupAt: order }, { number: order }],
        skip: (page - 1) * limit,
        take: limit,
        select: ADMIN_TRIP_SELECT,
      }),
      this.prisma.client.trip.count({ where }),
    ]);
    const items = rows.map((trip) => ({
      ...trip,
      problem: findProblem(trip, duringLeave),
    }));
    return paginate(items, total, { page, limit });
  }

  /** The numbers on top of the trips page and the dashboard. */
  async summary(companyId: string) {
    const duringLeave = await this.findDuringLeave(companyId);
    const [rows, attention, openIssues, inspections] = await Promise.all([
      this.prisma.client.trip.groupBy({
        by: ['status'],
        where: { companyId },
        _count: true,
      }),
      this.prisma.client.trip.count({
        where: { companyId, ...this.needsAttention(duringLeave) },
      }),
      this.prisma.client.vehicleIssue.count({
        where: { companyId, resolvedAt: null },
      }),
      this.prisma.client.inspection.count({ where: { companyId } }),
    ]);
    const of = (...statuses: TripStatus[]) =>
      rows
        .filter(({ status }) => statuses.includes(status))
        .reduce((sum, { _count }) => sum + _count, 0);
    return {
      total: rows.reduce((sum, { _count }) => sum + _count, 0),
      unassigned: of(TripStatus.PENDING),
      upcoming: of(...UPCOMING_STATUSES),
      active: of(...UNDERWAY_STATUSES),
      waiting: of(TripStatus.WAITING_FOR_CUSTOMER),
      completed: of(TripStatus.COMPLETED),
      cancelled: of(TripStatus.CANCELLED),
      attention,
      openIssues,
      inspections,
    };
  }

  async findOne(companyId: string, id: string) {
    const trip = await this.prisma.client.trip.findFirst({
      where: { id, companyId },
      select: TRIP_DETAIL_SELECT,
    });
    if (!trip) throw new NotFoundException(TRIP_ERRORS.NOT_FOUND);
    return {
      ...trip,
      problem: findProblem(trip, await this.findDuringLeave(companyId)),
      events: trip.events.map(({ actor, ...event }) => ({
        ...event,
        by: toActorName(actor),
      })),
      inspections: trip.inspections.map(({ checks, ...inspection }) => ({
        ...inspection,
        checks: checks.map((check) => ({
          ...check,
          label: checkpointLabel(check.checkpoint),
        })),
      })),
    };
  }

  /** Edits or reschedules a trip that hasn't started. Its driver is told what changed. */
  update(companyId: string, id: string, dto: SaveTripDto, actorId: string) {
    return this.changes.run(companyId, async (tx, notify) => {
      const before = await this.findForChange(tx, companyId, id);
      if (!UPCOMING_STATUSES.includes(before.status)) {
        throw new ConflictException(TRIP_ERRORS.ALREADY_STARTED);
      }

      const data = toColumns(dto);
      const changed = (
        Object.keys(FIELD_LABELS) as (keyof typeof FIELD_LABELS)[]
      ).filter((key) => data[key]?.valueOf() !== before[key]?.valueOf());
      if (changed.length === 0) return { ...before, problem: null };

      const rescheduled = changed.includes('pickupAt');
      if (rescheduled) this.assertNotPast(data.pickupAt);
      if ((rescheduled || changed.includes('endsAt')) && before.driver) {
        await this.assignments.assertAvailable(
          tx,
          companyId,
          { from: data.pickupAt, to: data.endsAt },
          { driverId: before.driver.id, vehicleId: before.vehicle!.id },
          id,
        );
      }

      const trip = await tx.trip.update({
        where: { id },
        data,
        select: ADMIN_TRIP_SELECT,
      });
      const labels = changed
        // A new pickup time moves the end along; that isn't news.
        .filter((key) => !(key === 'endsAt' && rescheduled))
        .map((key) => FIELD_LABELS[key])
        .join(', ');
      const detail = rescheduled
        ? `${labels}. Pickup was ${formatTime(before.pickupAt, trip)}, now ${formatTime(trip.pickupAt, trip)}`
        : labels;
      await addTripEvent(tx, {
        tripId: id,
        type: rescheduled ? TripEventType.RESCHEDULED : TripEventType.EDITED,
        status: trip.status,
        detail,
        actorId,
      });
      await this.activity.record(tx, {
        action: ActivityAction.TRIP_EDITED,
        actorId,
        companyId,
        targetName: tripName(trip),
        detail,
      });
      if (trip.driver) {
        await notify.user(trip.driver.id, tripMessages.updated(trip));
      }
      return { ...trip, problem: null };
    });
  }

  /** Also a trip that is on the road. The driver and vehicle stay on it as history. */
  cancel(companyId: string, id: string, reason: string, actorId: string) {
    return this.changes.run(companyId, async (tx, notify) => {
      const before = await this.findForChange(tx, companyId, id);
      if (OVER_STATUSES.includes(before.status)) {
        throw new ConflictException(TRIP_ERRORS.OVER);
      }
      const trip = await tx.trip.update({
        where: { id },
        data: {
          status: TripStatus.CANCELLED,
          cancelledAt: new Date(),
          cancelReason: reason,
        },
        select: ADMIN_TRIP_SELECT,
      });
      await endTripAssignment(tx, id);
      await addTripEvent(tx, {
        tripId: id,
        type: TripEventType.STATUS_CHANGED,
        status: trip.status,
        detail: reason,
        actorId,
      });
      await this.activity.record(tx, {
        action: ActivityAction.TRIP_CANCELLED,
        actorId,
        companyId,
        targetName: tripName(trip),
        detail: reason,
      });
      if (trip.driver) {
        await notify.user(trip.driver.id, tripMessages.cancelled(trip, reason));
      }
      return { ...trip, problem: null };
    });
  }

  // ---- helpers ----

  private assertNotPast(pickupAt: Date) {
    if (pickupAt.getTime() < Date.now() - PAST_GRACE_MS) {
      throw new BadRequestException(TRIP_ERRORS.IN_THE_PAST);
    }
  }

  private async findForChange(tx: PrismaTx, companyId: string, id: string) {
    const trip = await tx.trip.findFirst({
      where: { id, companyId },
      select: ADMIN_TRIP_SELECT,
    });
    if (!trip) throw new NotFoundException(TRIP_ERRORS.NOT_FOUND);
    return trip;
  }

  /** Trips whose driver took leave after getting them. SQL: Prisma can't compare the two tables. */
  private async findDuringLeave(companyId: string): Promise<Set<string>> {
    const rows = await this.prisma.client.$queryRaw<{ id: string }[]>`
      SELECT DISTINCT t.id FROM trips t
      JOIN driver_leaves l ON l."driverId" = t."driverId"
        AND l."startsAt" < t."endsAt" AND l."endsAt" > t."pickupAt"
      WHERE t."companyId" = ${companyId}::uuid
        AND t.status::text = ANY(${ASSIGNED_STATUSES as string[]})`;
    return new Set(rows.map(({ id }) => id));
  }

  /** The same rules as findProblem, for the database. */
  private needsAttention(duringLeave: Set<string>): Prisma.TripWhereInput {
    return {
      status: { in: ASSIGNED_STATUSES },
      OR: [
        { status: TripStatus.INSPECTION_FAILED },
        { driver: { status: { not: UserStatus.ACTIVE } } },
        { vehicle: { status: { not: VehicleStatus.ACTIVE } } },
        { id: { in: [...duringLeave] } },
      ],
    };
  }

  private buildWhere(
    companyId: string,
    { view, search, driverId, vehicleId, from, to }: ListTripsQueryDto,
    duringLeave: Set<string>,
  ): Prisma.TripWhereInput {
    const views: Record<TripView, Prisma.TripWhereInput> = {
      UNASSIGNED: { status: TripStatus.PENDING },
      UPCOMING: { status: { in: UPCOMING_STATUSES } },
      ACTIVE: { status: { in: UNDERWAY_STATUSES } },
      WAITING: { status: TripStatus.WAITING_FOR_CUSTOMER },
      ATTENTION: this.needsAttention(duringLeave),
      COMPLETED: { status: TripStatus.COMPLETED },
      CANCELLED: { status: TripStatus.CANCELLED },
    };
    const where: Prisma.TripWhereInput = {
      companyId,
      driverId,
      vehicleId,
      pickupAt: { gte: from, lt: to },
      AND: view && views[view],
    };
    if (search) {
      const contains = { contains: search, mode: 'insensitive' as const };
      const number = /^(?:trp-?)?(\d{1,9})$/i.exec(search)?.[1];
      where.OR = [
        ...(number ? [{ number: Number(number) }] : []),
        { customerName: contains },
        { customerPhone: contains },
        { pickupAddress: contains },
        { dropoffAddress: contains },
        { driver: { OR: [{ firstName: contains }, { lastName: contains }] } },
        { vehicle: { plateNumber: contains } },
      ];
    }
    return where;
  }
}
