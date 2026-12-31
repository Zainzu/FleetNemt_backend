import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { Trim } from '../../common/transformers/trim.transform';

export enum InspectionDecision {
  /** The vehicle may be used as it is. */
  APPROVE = 'APPROVE',
  /** E.g. after a repair: the driver inspects it again. */
  REINSPECT = 'REINSPECT',
}

export class ReviewInspectionDto {
  @ApiProperty({ enum: InspectionDecision })
  @IsEnum(InspectionDecision)
  decision!: InspectionDecision;

  @ApiPropertyOptional()
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}
