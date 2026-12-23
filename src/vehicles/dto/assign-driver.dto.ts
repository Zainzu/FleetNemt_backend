import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsUUID, ValidateIf } from 'class-validator';

export class AssignDriverDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'null takes the driver off the vehicle',
  })
  @ValidateIf((dto: AssignDriverDto) => dto.driverId !== null)
  @IsUUID()
  driverId!: string | null;

  @ApiPropertyOptional({
    description:
      'Go ahead when the vehicle or the driver is already taken (otherwise 409 ALREADY_ASSIGNED)',
  })
  @IsOptional()
  @IsBoolean()
  replace?: boolean;
}
