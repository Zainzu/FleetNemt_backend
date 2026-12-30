import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import type { AuthUser } from '../auth/types/auth-user';
import { CheckCondition, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { CHECKLIST, CHECKPOINT_KEYS } from './checklist';
import { SubmitInspectionDto } from './dto/submit-inspection.dto';
import { INSPECTION_ERRORS } from './inspections.constants';
import { INSPECTION_SELECT } from './selects/inspection.select';

const normalise = (name: string) =>
  name.trim().replace(/\s+/g, ' ').toLowerCase();

const isTaken = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === 'P2002';

@Injectable()
export class InspectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  /** Sending a photo again changes nothing, so the app can retry without knowing what arrived. */
  async savePhoto(driverId: string, id: string, photo: Buffer) {
    const existing = await this.prisma.client.inspectionPhoto.findUnique({
      where: { id },
      select: { driverId: true },
    });
    if (existing && existing.driverId !== driverId) {
      throw new ConflictException(INSPECTION_ERRORS.ID_TAKEN);
    }
    if (!existing) {
      await this.storage.save('inspections', id, photo);
      await this.prisma.client.inspectionPhoto.createMany({
        data: { id, driverId },
        skipDuplicates: true, // the same photo sent twice at once
      });
    }
    return { id };
  }

  async submit(driver: AuthUser, dto: SubmitInspectionDto) {
    const saved = await this.findOwn(driver.id, dto.id);
    if (saved) return saved;

    this.assertComplete(dto);
    await this.assertSigner(driver.id, dto.signedName);
    // A phone's clock may run ahead; an inspection can't be signed later than it arrives.
    const signedAt = new Date(Math.min(dto.signedAt.getTime(), Date.now()));
    await this.assertAssigned(driver.id, dto.vehicleId, signedAt);

    try {
      return await this.prisma.client.$transaction(async (tx) => {
        const inspection = await tx.inspection.create({
          data: {
            id: dto.id,
            companyId: driver.companyId!, // a DRIVER always has one (DB CHECK)
            driverId: driver.id,
            vehicleId: dto.vehicleId,
            signedName: dto.signedName,
            signedAt,
            checks: { createMany: { data: dto.checks } },
          },
          select: INSPECTION_SELECT,
        });
        for (const { id, angle, checkpoint } of dto.photos) {
          const { count } = await tx.inspectionPhoto.updateMany({
            where: { id, driverId: driver.id, inspectionId: null },
            data: { inspectionId: dto.id, angle, checkpoint },
          });
          if (count === 0) {
            throw new BadRequestException(INSPECTION_ERRORS.PHOTOS_MISSING);
          }
        }
        return inspection;
      });
    } catch (error) {
      // Sent twice at the same moment: the other one won.
      const winner = isTaken(error) && (await this.findOwn(driver.id, dto.id));
      if (winner) return winner;
      throw error;
    }
  }

  // ---- helpers ----

  private async findOwn(driverId: string, id: string) {
    const found = await this.prisma.client.inspection.findUnique({
      where: { id },
      select: { ...INSPECTION_SELECT, driverId: true },
    });
    if (!found) return null;
    const { driverId: owner, ...inspection } = found;
    if (owner !== driverId) {
      throw new ConflictException(INSPECTION_ERRORS.ID_TAKEN);
    }
    return inspection;
  }

  private assertComplete({ checks, photos }: SubmitInspectionDto) {
    const refuse = (message: string) => {
      throw new BadRequestException(message);
    };

    const checked = new Set(checks.map(({ checkpoint }) => checkpoint));
    if (
      checked.size !== checks.length ||
      !CHECKPOINT_KEYS.every((key) => checked.has(key))
    ) {
      refuse(INSPECTION_ERRORS.INCOMPLETE);
    }

    const damaged = checks.filter(
      ({ condition }) => condition === CheckCondition.DAMAGED,
    );
    if (damaged.some(({ note }) => !note)) {
      refuse(INSPECTION_ERRORS.NOTE_REQUIRED);
    }

    const angles = photos.flatMap(({ angle }) => angle ?? []);
    if (
      angles.length !== CHECKLIST.photoAngles.length ||
      new Set(angles).size !== angles.length
    ) {
      refuse(INSPECTION_ERRORS.ANGLES_REQUIRED);
    }

    const damagedKeys = new Set(damaged.map(({ checkpoint }) => checkpoint));
    const misplaced = photos.some(({ angle, checkpoint }) =>
      angle ? checkpoint : !checkpoint || !damagedKeys.has(checkpoint),
    );
    if (misplaced) refuse(INSPECTION_ERRORS.PHOTO_PLACE);
  }

  private async assertSigner(driverId: string, signedName: string) {
    const { firstName, lastName } =
      await this.prisma.client.user.findUniqueOrThrow({
        where: { id: driverId },
        select: { firstName: true, lastName: true },
      });
    if (normalise(signedName) !== normalise(`${firstName} ${lastName}`)) {
      throw new BadRequestException(INSPECTION_ERRORS.WRONG_NAME);
    }
  }

  /** Assigned when they signed, not now: the vehicle may have changed while the phone was offline. */
  private async assertAssigned(
    driverId: string,
    vehicleId: string,
    signedAt: Date,
  ) {
    const assignment = await this.prisma.client.vehicleAssignment.findFirst({
      where: {
        driverId,
        vehicleId,
        OR: [{ endedAt: null }, { endedAt: { gte: signedAt } }],
      },
      select: { id: true },
    });
    if (!assignment) {
      throw new BadRequestException(INSPECTION_ERRORS.NOT_YOUR_VEHICLE);
    }
  }
}
