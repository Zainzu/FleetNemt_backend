import { ApiProperty } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Trim } from '../../common/transformers/trim.transform';

export class StartImpersonationDto {
  @ApiProperty()
  @IsUUID()
  companyId!: string;

  @ApiProperty({ example: 'Ticket 1042: driver list looks empty' })
  @Trim()
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;

  @ApiProperty({ description: "The super admin's own password" })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password!: string;

  @ApiProperty({ description: 'From the authenticator app' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  code!: string;
}
