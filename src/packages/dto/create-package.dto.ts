import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, IsNotEmpty, IsString, MaxLength, Min } from 'class-validator';

export class CreatePackageDto {
  @ApiProperty({ example: 'Basic' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @ApiProperty({ example: 10 })
  @IsInt()
  @Min(1)
  maxDrivers!: number;

  @ApiProperty({ example: 30 })
  @IsInt()
  @Min(1)
  durationDays!: number;

  @ApiProperty({ example: 4999, description: 'Price in cents: 4999 = $49.99' })
  @IsInt()
  @Min(0)
  priceCents!: number;
}
