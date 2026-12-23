import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDate,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { Trim } from '../../common/transformers/trim.transform';
import { ActivityType } from '../activity-type';

export class ListActivityQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Matches who did it, the driver, vehicle, package or company',
  })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ enum: ActivityType })
  @IsOptional()
  @IsEnum(ActivityType)
  type?: ActivityType;

  @ApiPropertyOptional({ description: 'At or after this moment' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  @ApiPropertyOptional({ description: 'Before this moment' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;
}
