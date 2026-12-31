import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDate,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { Trim } from '../../common/transformers/trim.transform';

/** The groups an admin looks at. A trip can be in more than one. */
export enum TripView {
  UNASSIGNED = 'UNASSIGNED',
  UPCOMING = 'UPCOMING',
  ACTIVE = 'ACTIVE',
  WAITING = 'WAITING',
  /** Can't go ahead with the driver and vehicle it has. */
  ATTENTION = 'ATTENTION',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

export class ListTripsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Matches trip number, customer, address, driver or plate',
  })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ enum: TripView })
  @IsOptional()
  @IsEnum(TripView)
  view?: TripView;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  driverId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  vehicleId?: string;

  @ApiPropertyOptional({ description: 'Pickup from this moment on' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  @ApiPropertyOptional({ description: 'Pickup before this moment' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;
}
