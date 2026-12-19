import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { PackageStatus } from '../../generated/prisma/client';

export class UpdatePackageStatusDto {
  @ApiProperty({ enum: PackageStatus })
  @IsEnum(PackageStatus)
  status!: PackageStatus;
}
