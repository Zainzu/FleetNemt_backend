import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsTimeZone,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Trim } from '../../common/transformers/trim.transform';

/** Used to create a trip and to edit one: the form always sends every field. */
export class SaveTripDto {
  @ApiProperty({ example: 'Mary Johnson' })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  customerName!: string;

  @ApiProperty({ example: '+1 555 123 4567' })
  @Trim()
  @IsString()
  @Matches(/^\+?[\d\s().-]{5,25}$/, {
    message: 'customerPhone must be a phone number',
  })
  customerPhone!: string;

  @ApiProperty()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  pickupAddress!: string;

  @ApiProperty()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  dropoffAddress!: string;

  @ApiProperty()
  @Type(() => Date)
  @IsDate()
  pickupAt!: Date;

  @ApiProperty({
    description:
      'From pickup until the driver is free again, waiting and return included',
    example: 60,
  })
  @IsInt()
  @Min(5)
  @Max(24 * 60)
  durationMinutes!: number;

  @ApiProperty({
    description: 'Zone of the person planning it',
    example: 'America/Chicago',
  })
  @IsTimeZone()
  timeZone!: string;

  @ApiProperty({
    description: 'The driver waits and brings the customer back',
  })
  @IsBoolean()
  waitForCustomer!: boolean;

  @ApiPropertyOptional({ description: 'Only with waitForCustomer' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(24 * 60)
  waitMinutes?: number | null;

  @ApiPropertyOptional({ example: 'Dialysis, 10:30 AM, Dr. Lee' })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  appointment?: string | null;

  @ApiPropertyOptional({
    description: 'Only with waitForCustomer. Without it: the pickup address',
  })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  returnAddress?: string | null;

  @ApiPropertyOptional()
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  instructions?: string | null;
}
