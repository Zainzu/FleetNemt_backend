import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDate, IsOptional, IsUUID } from 'class-validator';

export class AvailabilityQueryDto {
  @ApiProperty()
  @Type(() => Date)
  @IsDate()
  from!: Date;

  @ApiProperty()
  @Type(() => Date)
  @IsDate()
  to!: Date;

  @ApiPropertyOptional({ description: "Don't count this trip itself" })
  @IsOptional()
  @IsUUID()
  tripId?: string;
}
