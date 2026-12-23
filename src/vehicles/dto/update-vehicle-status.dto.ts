import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { VehicleStatus } from '../../generated/prisma/client';

export class UpdateVehicleStatusDto {
  @ApiProperty({ enum: VehicleStatus, example: VehicleStatus.IN_MAINTENANCE })
  @IsEnum(VehicleStatus)
  status!: VehicleStatus;
}
