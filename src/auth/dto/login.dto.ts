import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsString,
  MaxLength,
} from 'class-validator';
import { ClientType } from '../../generated/prisma/client';

export class LoginDto {
  @ApiProperty({ example: 'superadmin@fleetnemt.local' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  email!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password!: string;

  @ApiProperty({
    enum: ClientType,
    description:
      'WEB: refresh token is set as an httpOnly cookie. MOBILE: it is returned in the body.',
  })
  @IsEnum(ClientType)
  clientType!: ClientType;
}
