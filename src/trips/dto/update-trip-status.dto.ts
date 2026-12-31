import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { TripStatus } from '../../generated/prisma/client';
import { UNDERWAY_STATUSES } from '../trip-status';

const DRIVER_STATUSES = [...UNDERWAY_STATUSES, TripStatus.COMPLETED];

export class UpdateTripStatusDto {
  @ApiProperty({ enum: DRIVER_STATUSES })
  @IsIn(DRIVER_STATUSES)
  status!: TripStatus;
}
