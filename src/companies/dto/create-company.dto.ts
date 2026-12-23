import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { NormalizeEmail } from '../../common/transformers/normalize-email.transform';
import { Trim } from '../../common/transformers/trim.transform';

/** A company and its first admin, who is invited by email to set a password. */
export class CreateCompanyDto {
  @ApiProperty({ example: 'Acme Transport LLC' })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @ApiProperty({ example: '12 Main St, Dallas, TX' })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  address!: string;

  @ApiProperty({ example: 'Ali' })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  adminFirstName!: string;

  @ApiProperty({ example: 'Khan' })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  adminLastName!: string;

  @ApiProperty({ example: 'ali@acme-transport.com' })
  @NormalizeEmail()
  @IsEmail()
  adminEmail!: string;

  @ApiPropertyOptional({ example: '+1 555 123 4567' })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(20)
  adminPhone?: string;
}
