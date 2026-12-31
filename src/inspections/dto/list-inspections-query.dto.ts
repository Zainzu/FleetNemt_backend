import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { Trim } from '../../common/transformers/trim.transform';

export class ListInspectionsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Matches driver or plate' })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ enum: ['GOOD', 'DAMAGED'] })
  @IsOptional()
  @IsIn(['GOOD', 'DAMAGED'])
  result?: 'GOOD' | 'DAMAGED';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  vehicleId?: string;
}
