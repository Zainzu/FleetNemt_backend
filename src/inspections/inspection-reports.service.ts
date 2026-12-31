import { Injectable, NotFoundException } from '@nestjs/common';
import { paginate } from '../common/responses/paginated.result';
import { CheckCondition, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { CHECKLIST, checkpointLabel } from './checklist';
import { ListInspectionsQueryDto } from './dto/list-inspections-query.dto';
import { INSPECTION_SELECT } from './selects/inspection.select';

const REPORT_SELECT = {
  ...INSPECTION_SELECT,
  suitable: true,
  driver: { select: { id: true, firstName: true, lastName: true } },
  trip: { select: { id: true, number: true } },
} satisfies Prisma.InspectionSelect;

const DAMAGED = { condition: CheckCondition.DAMAGED };

const ANGLE_LABELS = Object.fromEntries(
  CHECKLIST.photoAngles.map(({ key, label }) => [key, label]),
);

/** What a company admin reads: every inspection of their own company. They are never changed. */
@Injectable()
export class InspectionReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async findAll(
    companyId: string,
    { page, limit, search, result, vehicleId }: ListInspectionsQueryDto,
  ) {
    const where: Prisma.InspectionWhereInput = { companyId, vehicleId };
    if (result) {
      where.checks =
        result === 'DAMAGED' ? { some: DAMAGED } : { none: DAMAGED };
    }
    if (search) {
      const contains = { contains: search, mode: 'insensitive' as const };
      where.OR = [
        { signedName: contains },
        { vehicle: { plateNumber: contains } },
      ];
    }
    const [rows, total] = await Promise.all([
      this.prisma.client.inspection.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          ...REPORT_SELECT,
          _count: { select: { checks: { where: DAMAGED } } },
        },
      }),
      this.prisma.client.inspection.count({ where }),
    ]);
    const items = rows.map(({ _count, ...row }) => ({
      ...row,
      damaged: _count.checks,
    }));
    return paginate(items, total, { page, limit });
  }

  async findOne(companyId: string, id: string) {
    const found = await this.prisma.client.inspection.findFirst({
      where: { id, companyId },
      select: {
        ...REPORT_SELECT,
        checks: { select: { checkpoint: true, condition: true, note: true } },
        photos: {
          orderBy: { createdAt: 'asc' },
          select: { id: true, angle: true, checkpoint: true },
        },
      },
    });
    if (!found) throw new NotFoundException('Inspection not found');
    return {
      ...found,
      checks: found.checks.map((check) => ({
        ...check,
        label: checkpointLabel(check.checkpoint),
      })),
      photos: found.photos.map(({ angle, checkpoint, ...photo }) => ({
        ...photo,
        checkpoint,
        label: angle ? ANGLE_LABELS[angle] : checkpointLabel(checkpoint!),
      })),
    };
  }

  async readPhoto(companyId: string, photoId: string) {
    const photo = await this.prisma.client.inspectionPhoto.findFirst({
      where: { id: photoId, inspection: { companyId } },
      select: { id: true },
    });
    if (!photo) throw new NotFoundException('Photo not found');
    return this.storage.read('inspections', photo.id);
  }
}
