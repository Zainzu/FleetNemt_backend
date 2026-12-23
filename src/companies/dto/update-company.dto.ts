import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator';
import { Trim } from '../../common/transformers/trim.transform';

/** Fields may be left out, but not sent as null (which @IsOptional() would allow). */
const IfSent = () => ValidateIf((_, value) => value !== undefined);

export class UpdateCompanyDto {
  @ApiPropertyOptional({ example: 'Acme Transport LLC' })
  @IfSent()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ example: '12 Main St, Dallas, TX' })
  @IfSent()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  address?: string;
}
