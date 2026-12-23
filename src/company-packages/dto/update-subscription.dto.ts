import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { Trim } from '../../common/transformers/trim.transform';
import { PackageAction } from '../../generated/prisma/client';
import { SUBSCRIPTION_ACTIONS } from '../company-packages.constants';
import type { SubscriptionAction } from '../company-packages.constants';

export class UpdateSubscriptionDto {
  @ApiProperty({ enum: SUBSCRIPTION_ACTIONS, example: PackageAction.PAUSED })
  @IsIn(SUBSCRIPTION_ACTIONS)
  action!: SubscriptionAction;

  @ApiPropertyOptional({
    example: 30,
    description: 'Days to add. Required for EXTENDED, ignored otherwise',
  })
  @ValidateIf(
    (dto: UpdateSubscriptionDto) => dto.action === PackageAction.EXTENDED,
  )
  @IsInt()
  @Min(1)
  @Max(3650)
  days?: number;

  @ApiPropertyOptional({
    example: 'Requested by the company',
    description: 'Kept in the subscription history',
  })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
