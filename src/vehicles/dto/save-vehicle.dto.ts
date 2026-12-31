import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Trim } from '../../common/transformers/trim.transform';

/** Next year's models are sold this year. */
const NEWEST_YEAR = new Date().getFullYear() + 1;

/** Used to add a vehicle and to edit one: the form always sends every field. */
export class SaveVehicleDto {
  @ApiProperty({ example: 'ABC 1234' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value.trim().replace(/\s+/g, ' ').toUpperCase()
      : value,
  )
  @IsString()
  @Matches(/[\p{L}\p{N}]/u, {
    message: 'plateNumber must contain letters or numbers',
  })
  @MaxLength(20)
  plateNumber!: string;

  @ApiProperty({ example: 'Ford' })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  make!: string;

  @ApiProperty({ example: 'Transit' })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  model!: string;

  @ApiProperty({ example: 2024 })
  @IsInt()
  @Min(1950)
  @Max(NEWEST_YEAR)
  year!: number;

  @ApiPropertyOptional({ example: '1FTBR1C8XPKA12345' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsOptional()
  @Matches(/^[A-HJ-NPR-Z0-9]{17}$/, {
    message: 'vin must be 17 letters and numbers, without I, O and Q',
  })
  vin?: string | null;

  @ApiPropertyOptional({ example: 'White' })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(30)
  color?: string | null;

  @ApiPropertyOptional({ example: 8 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  seats?: number | null;
}
