import { ConflictException, Injectable } from '@nestjs/common';
import type { AuthUser } from '../auth/types/auth-user';
import { Prisma } from '../generated/prisma/client';
import { INSPECTION_VALID_HOURS } from '../inspections/inspections.constants';
import { INSPECTION_SELECT } from '../inspections/selects/inspection.select';
import { PrismaService } from '../prisma/prisma.service';
import { CURRENT } from '../vehicles/assignments';
import { SHIFT_ERROR_CODES, SHIFT_ERRORS } from './shifts.constants';

const SHIFT_SELECT = {
  id: true,
  startedAt: true,
  endedAt: true,
} satisfies Prisma.ShiftSelect;

type ShiftRow = Prisma.ShiftGetPayload<{ select: typeof SHIFT_SELECT }>;

/** With the seconds worked so far: the phone's clock may be wrong. */
const toShift = (shift: ShiftRow) => ({
  ...shift,
  secondsWorked: Math.max(
    0,
    Math.floor(
      ((shift.endedAt ?? new Date()).getTime() - shift.startedAt.getTime()) /
        1000,
    ),
  ),
});

@Injectable()
export class ShiftsService {
  constructor(private readonly prisma: PrismaService) {}

  async current(driverId: string) {
    const [shift, vehicleId] = await Promise.all([
      this.findOpen(driverId),
      this.findVehicleId(driverId),
    ]);
    return {
      shift: shift && toShift(shift),
      inspection:
        vehicleId && (await this.findValidInspection(driverId, vehicleId)),
    };
  }

  /** Needs a signed inspection of the vehicle the driver has now. Already clocked in: no change. */
  async start(driver: AuthUser) {
    const open = await this.findOpen(driver.id);
    if (open) return toShift(open);

    const vehicleId = await this.findVehicleId(driver.id);
    if (!vehicleId) {
      throw new ConflictException({
        message: SHIFT_ERRORS.NO_VEHICLE,
        errorCode: SHIFT_ERROR_CODES.NO_VEHICLE,
      });
    }
    const inspection = await this.findValidInspection(driver.id, vehicleId);
    if (!inspection) {
      throw new ConflictException({
        message: SHIFT_ERRORS.INSPECTION_REQUIRED,
        errorCode: SHIFT_ERROR_CODES.INSPECTION_REQUIRED,
      });
    }

    try {
      return toShift(
        await this.prisma.client.shift.create({
          data: {
            companyId: driver.companyId!, // a DRIVER always has one (DB CHECK)
            driverId: driver.id,
            inspectionId: inspection.id,
          },
          select: SHIFT_SELECT,
        }),
      );
    } catch (error) {
      // Tapped twice at once: the index allows one running shift, so the other tap started it.
      const winner =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002' &&
        (await this.findOpen(driver.id));
      if (winner) return toShift(winner);
      throw error;
    }
  }

  async end(driverId: string) {
    const [shift] = await this.prisma.client.shift.updateManyAndReturn({
      where: { driverId, endedAt: null },
      data: { endedAt: new Date() },
      select: SHIFT_SELECT,
    });
    if (!shift) throw new ConflictException(SHIFT_ERRORS.NOT_CLOCKED_IN);
    return toShift(shift);
  }

  // ---- helpers ----

  private findOpen(driverId: string) {
    return this.prisma.client.shift.findFirst({
      where: { driverId, endedAt: null },
      select: SHIFT_SELECT,
    });
  }

  private async findVehicleId(driverId: string): Promise<string | null> {
    const assignment = await this.prisma.client.vehicleAssignment.findFirst({
      where: { driverId, ...CURRENT },
      select: { vehicleId: true },
    });
    return assignment?.vehicleId ?? null;
  }

  private findValidInspection(driverId: string, vehicleId: string) {
    const oldest = new Date(Date.now() - INSPECTION_VALID_HOURS * 3_600_000);
    return this.prisma.client.inspection.findFirst({
      where: { driverId, vehicleId, signedAt: { gte: oldest } },
      orderBy: { signedAt: 'desc' },
      select: INSPECTION_SELECT,
    });
  }
}
