import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  Equals,
  IsArray,
  IsBoolean,
  IsDate,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Trim } from '../../common/transformers/trim.transform';
import { CheckCondition, PhotoAngle } from '../../generated/prisma/client';
import { CHECKPOINT_KEYS } from '../checklist';

export class InspectionCheckDto {
  @ApiProperty({ enum: CHECKPOINT_KEYS })
  @IsIn(CHECKPOINT_KEYS)
  checkpoint!: string;

  @ApiProperty({ enum: CheckCondition })
  @IsEnum(CheckCondition)
  condition!: CheckCondition;

  @ApiPropertyOptional({ description: 'Required when DAMAGED' })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** An uploaded photo: of one side of the vehicle, or of the damage at a checkpoint. */
export class InspectionPhotoDto {
  @ApiProperty()
  @IsUUID()
  id!: string;

  @ApiPropertyOptional({ enum: PhotoAngle })
  @IsOptional()
  @IsEnum(PhotoAngle)
  angle?: PhotoAngle;

  @ApiPropertyOptional({ enum: CHECKPOINT_KEYS })
  @IsOptional()
  @IsIn(CHECKPOINT_KEYS)
  checkpoint?: string;
}

export class SubmitInspectionDto {
  @ApiProperty({ description: 'Made by the app; the same id is saved once' })
  @IsUUID()
  id!: string;

  @ApiProperty()
  @IsUUID()
  vehicleId!: string;

  @ApiPropertyOptional({ description: 'The trip it is made for' })
  @IsOptional()
  @IsUUID()
  tripId?: string;

  @ApiPropertyOptional({
    description: 'Is the vehicle suitable for the trip? Required with tripId',
  })
  @IsOptional()
  @IsBoolean()
  suitable?: boolean;

  @ApiProperty({ type: [InspectionCheckDto] })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => InspectionCheckDto)
  checks!: InspectionCheckDto[];

  @ApiProperty({ type: [InspectionPhotoDto] })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => InspectionPhotoDto)
  photos!: InspectionPhotoDto[];

  @ApiProperty({ description: "The driver's full name, typed by them" })
  @Trim()
  @IsString()
  @MaxLength(101)
  signedName!: string;

  @ApiProperty({ description: 'When it was signed, on the phone' })
  @Type(() => Date)
  @IsDate()
  signedAt!: Date;

  /** "I confirm this inspection reflects the vehicle's condition." */
  @ApiProperty()
  @Equals(true, { message: 'Confirm the declaration to submit' })
  confirmed!: boolean;
}
