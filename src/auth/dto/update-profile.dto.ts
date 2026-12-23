import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator';
import { Trim } from '../../common/transformers/trim.transform';

/** Skips fields that weren't sent. Unlike IsOptional, null is still checked (and refused). */
const IfSent = () => ValidateIf((_, value) => value !== undefined);

export class UpdateProfileDto {
  @ApiPropertyOptional()
  @Trim()
  @IfSent()
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  firstName?: string;

  @ApiPropertyOptional()
  @Trim()
  @IfSent()
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  lastName?: string;

  @ApiPropertyOptional({ description: 'Empty removes the number' })
  @Trim()
  @IfSent()
  @IsString()
  @MaxLength(20)
  phone?: string;
}
