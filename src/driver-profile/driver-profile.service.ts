import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ActivityService } from '../activity/activity.service';
import type { AuthUser } from '../auth/types/auth-user';
import { ActivityAction } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { UpdateDriverProfileDto } from './dto/update-driver-profile.dto';
import {
  DRIVER_PROFILE_SELECT,
  toDriverProfile,
} from './selects/driver-profile.select';

/** "" removes a value; undefined leaves it alone. */
const orNull = (text?: string) => (text === '' ? null : text);
const toDate = (day?: string) =>
  day ? new Date(day) : (orNull(day) as null | undefined);

@Injectable()
export class DriverProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    private readonly storage: StorageService,
  ) {}

  async get(driverId: string) {
    return toDriverProfile(
      await this.prisma.client.user.findUniqueOrThrow({
        where: { id: driverId },
        select: DRIVER_PROFILE_SELECT,
      }),
    );
  }

  /** The first save creates the profile. */
  async update(driver: AuthUser, dto: UpdateDriverProfileDto) {
    const dateOfBirth = toDate(dto.dateOfBirth);
    if (dateOfBirth && dateOfBirth > new Date()) {
      throw new BadRequestException('Your date of birth must be in the past');
    }
    const data = {
      dateOfBirth,
      address: orNull(dto.address),
      emergencyName: orNull(dto.emergencyName),
      emergencyPhone: orNull(dto.emergencyPhone),
      emergencyRelation: orNull(dto.emergencyRelation),
      licenceNumber: orNull(dto.licenceNumber),
      licenceExpiresOn: toDate(dto.licenceExpiresOn),
    };

    return this.prisma.client.$transaction(async (tx) => {
      await tx.driverProfile.upsert({
        where: { userId: driver.id },
        create: { userId: driver.id, ...data },
        update: data,
      });
      const { firstName, lastName, ...row } = await tx.user.update({
        where: { id: driver.id },
        data: { phone: orNull(dto.phone) },
        select: { ...DRIVER_PROFILE_SELECT, firstName: true, lastName: true },
      });
      // The company sees who changed a driver's details, whether it was them or the driver.
      await this.activity.record(tx, {
        action: ActivityAction.DRIVER_EDITED,
        actorId: driver.id,
        companyId: driver.companyId,
        targetName: `${firstName} ${lastName}`,
      });
      return toDriverProfile(row);
    });
  }

  async setPhoto(driverId: string, photo: Buffer) {
    const photoId = randomUUID();
    const before = await this.prisma.client.driverProfile.findUnique({
      where: { userId: driverId },
      select: { photoId: true },
    });
    await this.storage.save('profiles', photoId, photo);
    await this.prisma.client.driverProfile.upsert({
      where: { userId: driverId },
      create: { userId: driverId, photoId },
      update: { photoId },
    });
    if (before?.photoId) await this.storage.remove('profiles', before.photoId);
    return this.get(driverId);
  }

  async readPhoto(driverId: string, photoId: string) {
    const own = await this.prisma.client.driverProfile.findFirst({
      where: { userId: driverId, photoId },
      select: { userId: true },
    });
    if (!own) throw new NotFoundException('Photo not found');
    return this.storage.read('profiles', photoId);
  }
}
