import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, Matches } from 'class-validator';
import { NormalizeEmail } from '../../common/transformers/normalize-email.transform';

export class VerifyEmailDto {
  @ApiProperty()
  @NormalizeEmail()
  @IsEmail()
  email!: string;

  @ApiProperty({ example: '482913' })
  @Matches(/^\d{6}$/, { message: 'code must be 6 digits' })
  code!: string;
}
