import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ActivityService } from '../activity/activity.service';
import { ChangesService } from '../changes/changes.service';
import { paginate } from '../common/responses/paginated.result';
import { ActivityAction, Prisma } from '../generated/prisma/client';
import { checkpointLabel } from '../inspections/checklist';
import { PrismaService } from '../prisma/prisma.service';
import { toActorName } from '../trips/selects/trip.select';
import { CreateVehicleIssueDto } from './dto/create-vehicle-issue.dto';
import { ListVehicleIssuesQueryDto } from './dto/list-vehicle-issues-query.dto';

const PERSON = { select: { firstName: true, lastName: true, role: true } };

const ISSUE_SELECT = {
  id: true,
  checkpoint: true,
  description: true,
  createdAt: true,
  resolvedAt: true,
  resolution: true,
  inspectionId: true,
  vehicle: {
    select: {
      id: true,
      plateNumber: true,
      make: true,
      model: true,
      status: true,
    },
  },
  reportedBy: PERSON,
  resolvedBy: PERSON,
} satisfies Prisma.VehicleIssueSelect;

type IssueRow = Prisma.VehicleIssueGetPayload<{ select: typeof ISSUE_SELECT }>;

const toIssue = ({
  checkpoint,
  reportedBy,
  resolvedBy,
  ...issue
}: IssueRow) => ({
  ...issue,
  /** The part of the vehicle, when it came from an inspection. */
  part: checkpoint && checkpointLabel(checkpoint),
  reportedBy: toActorName(reportedBy),
  resolvedBy: resolvedBy && toActorName(resolvedBy),
});

/** Defects and repairs of ONE company's vehicles. Drivers add theirs through an inspection. */
@Injectable()
export class VehicleIssuesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    private readonly changes: ChangesService,
  ) {}

  async findAll(
    companyId: string,
    { page, limit, status, vehicleId }: ListVehicleIssuesQueryDto,
  ) {
    const where: Prisma.VehicleIssueWhereInput = {
      companyId,
      vehicleId,
      resolvedAt: status && (status === 'OPEN' ? null : { not: null }),
    };
    const [rows, total] = await Promise.all([
      this.prisma.client.vehicleIssue.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: ISSUE_SELECT,
      }),
      this.prisma.client.vehicleIssue.count({ where }),
    ]);
    return paginate(rows.map(toIssue), total, { page, limit });
  }

  create(companyId: string, dto: CreateVehicleIssueDto, actorId: string) {
    return this.changes.run(companyId, async (tx) => {
      const vehicle = await tx.vehicle.findFirst({
        where: { id: dto.vehicleId, companyId },
        select: { plateNumber: true },
      });
      if (!vehicle) throw new NotFoundException('Vehicle not found');
      const issue = await tx.vehicleIssue.create({
        data: { ...dto, companyId, reportedById: actorId },
        select: ISSUE_SELECT,
      });
      await this.activity.record(tx, {
        action: ActivityAction.VEHICLE_ISSUE_REPORTED,
        actorId,
        companyId,
        targetName: vehicle.plateNumber,
        detail: dto.description,
      });
      return toIssue(issue);
    });
  }

  /** Doesn't put the vehicle back in service: that stays the admin's own decision. */
  resolve(
    companyId: string,
    id: string,
    resolution: string | undefined,
    actorId: string,
  ) {
    return this.changes.run(companyId, async (tx) => {
      const before = await tx.vehicleIssue.findFirst({
        where: { id, companyId },
        select: { resolvedAt: true },
      });
      if (!before) throw new NotFoundException('Issue not found');
      if (before.resolvedAt) {
        throw new ConflictException('This issue is already resolved');
      }
      const issue = await tx.vehicleIssue.update({
        where: { id },
        data: {
          resolvedAt: new Date(),
          resolvedById: actorId,
          resolution: resolution || null,
        },
        select: ISSUE_SELECT,
      });
      await this.activity.record(tx, {
        action: ActivityAction.VEHICLE_ISSUE_RESOLVED,
        actorId,
        companyId,
        targetName: issue.vehicle.plateNumber,
        detail: resolution || issue.description,
      });
      return toIssue(issue);
    });
  }
}
